"""Collect and validate the PRISM continuation after the historical study."""
import argparse
from datetime import date, timedelta
import gzip
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb
import pandas as pd

from backfill import END, ROOT, collect_prism, parse_prism, prism_jobs, write_json
from historical_database import SOURCES, compute_metrics

FIRST_DAY = END + timedelta(days=1)
SOURCE = SOURCES[0]
OUTPUT = ROOT / 'data/recent_prism'


def export_recent(cache, last_day):
    frames = []
    responses = []
    for year, batch, start, end, schools in prism_jobs(FIRST_DAY, last_day):
        path = cache / 'prism' / f'{year}_{batch:02}.csv.gz'
        raw = gzip.decompress(path.read_bytes())
        response = json.loads(path.with_suffix('.json').read_text())
        if response['sha256'] != sha256(raw).hexdigest():
            raise ValueError(f'PRISM response checksum mismatch for {path.name}')
        frames.append(parse_prism(raw, schools.cell_id, start.isoformat(), end.isoformat()))
        responses.append(response)

    mapping = pd.read_csv(ROOT / 'data/school_cells.csv', dtype={'school_id': str})
    mapping = mapping.loc[mapping.source.eq(SOURCE), ['school_id', 'cell_id']]
    schools = pd.read_csv(ROOT / 'data/schools.csv', dtype={'school_id': str})
    if mapping.school_id.duplicated().any() or set(mapping.school_id) != set(schools.school_id):
        raise ValueError('PRISM mapping must cover each school exactly once')
    temperatures = pd.concat(frames, ignore_index=True)
    day_count = (last_day - FIRST_DAY).days + 1
    if (
        temperatures.duplicated(['cell_id', 'date']).any()
        or set(temperatures.cell_id) != set(mapping.cell_id)
        or temperatures.date.min().date() != FIRST_DAY
        or temperatures.date.max().date() != last_day
        or len(temperatures) != mapping.cell_id.nunique() * day_count
        or temperatures[['tmin_c', 'tmax_c']].isna().any().any()
    ):
        raise ValueError('Recent PRISM must have one valid temperature pair for every cell and day')

    with duckdb.connect() as db:
        db.register('temperatures', temperatures)
        db.execute(f"""CREATE VIEW grid_daily AS SELECT '{SOURCE}' AS source,
                   cell_id, date::DATE AS date, tmin_c, tmax_c FROM temperatures""")
        windows = []
        for year in range(FIRST_DAY.year, last_day.year + 1):
            start = date(year, 8, 1)
            if start > last_day:
                break
            school_year_end = date(year + 1, 6, 30)
            observed_end = min(school_year_end, last_day)
            frame = compute_metrics(db, start, observed_end)
            frame = mapping.merge(frame, on='cell_id', how='left', validate='m:m')
            expected_days = (observed_end - start).days + 1
            if (
                len(frame) != len(schools) * 3
                or frame.duplicated(['school_id', 'threshold_f']).any()
                or not frame.valid_pair_days.eq(expected_days).all()
                or not frame.hot_days_observed.le(frame.valid_tmax_days).all()
            ):
                raise ValueError(f'Incomplete PRISM heat metrics for {year}–{year + 1}')
            frame['school_year'] = f'{year}-{(year + 1) % 100:02}'
            frame['start_date'] = start
            frame['observed_through'] = observed_end
            frame['school_year_end'] = school_year_end
            frame['complete_school_year'] = observed_end == school_year_end
            frame['hot_day_fraction'] = frame.hot_days_observed / frame.valid_tmax_days
            windows.append(frame)
        metrics = pd.concat(windows, ignore_index=True)

        OUTPUT.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=OUTPUT) as staging:
            staging = Path(staging)
            db.execute('''COPY (SELECT cell_id, date, tmin_c, tmax_c FROM grid_daily
                        ORDER BY cell_id, date) TO ? (FORMAT PARQUET, COMPRESSION ZSTD)''',
                       [str(staging / 'temperature.parquet')])
            metrics.to_parquet(staging / 'school_heat_metrics.parquet', index=False, compression='zstd')
            report = {
                'source': SOURCE,
                'start': FIRST_DAY.isoformat(),
                'end': last_day.isoformat(),
                'days': day_count,
                'grid_cells': mapping.cell_id.nunique(),
                'schools': len(schools),
                'cell_day_rows': len(temperatures),
                'school_day_rows': len(schools) * day_count,
                'school_heat_metric_rows': len(metrics),
                'sha256': {p.name: sha256(p.read_bytes()).hexdigest() for p in staging.glob('*.parquet')},
                'responses': responses,
            }
            write_json(staging / 'validation.json', report)
            for name in ('temperature.parquet', 'school_heat_metrics.parquet', 'validation.json'):
                (staging / name).replace(OUTPUT / name)
    print(f'Published {len(temperatures):,} cell/day pairs and {len(metrics):,} school heat metrics locally.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--end', type=date.fromisoformat, required=True,
                        help='Latest PRISM observation date to include, YYYY-MM-DD')
    parser.add_argument('--workers', type=int, default=2)
    parser.add_argument('--cache', type=Path, default=ROOT.parent / 'heat-cache')
    args = parser.parse_args()
    if args.end < date(FIRST_DAY.year, 8, 1):
        parser.error('The end date must include at least the first date of the 2025–26 heat metric window.')
    cache = args.cache / f'prism-recent-{FIRST_DAY}_{args.end}'
    collect_prism(cache, args.workers, FIRST_DAY, args.end)
    export_recent(cache, args.end)


if __name__ == '__main__':
    main()

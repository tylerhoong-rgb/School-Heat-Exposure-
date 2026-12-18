"""Export the repository's verified school metrics and Census boundaries for the dashboard."""
from argparse import ArgumentParser
from io import BytesIO
import json
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

import pandas as pd
from rasterio.warp import transform
import shapefile

ROOT = Path(__file__).resolve().parents[1]
ASSETS = Path(__file__).resolve().parent / 'assets'
CENSUS_URL = 'https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_us_county_5m.zip'


def write(name, data):
    (ASSETS / name).write_text(json.dumps(data, separators=(',', ':'), allow_nan=False), encoding='utf-8')


def project(lon, lat):
    x, y = transform('EPSG:4269', 'EPSG:3310', list(lon), list(lat))
    return [[round(a / 1000, 2), round(-b / 1000, 2)] for a, b in zip(x, y)]


def boundaries(raw):
    result = {}
    with ZipFile(BytesIO(raw)) as archive:
        stem = 'cb_2025_us_county_5m'
        with shapefile.Reader(shp=BytesIO(archive.read(stem + '.shp')),
                              dbf=BytesIO(archive.read(stem + '.dbf'))) as districts:
            for entry in districts.iterShapeRecords():
                if entry.record['STATEFP'] != '06':
                    continue
                shape = entry.shape
                starts = list(shape.parts) + [len(shape.points)]
                result[entry.record['NAME']] = [
                    project(*zip(*shape.points[a:b])) for a, b in zip(starts, starts[1:])
                ]
    if len(result) != 58:
        raise ValueError('Expected California’s 58 counties')
    cities = [('Sacramento', -121.49, 38.58), ('San Francisco', -122.42, 37.77),
              ('Fresno', -119.79, 36.74), ('Los Angeles', -118.24, 34.05),
              ('San Diego', -117.16, 32.72)]
    return dict(counties=result, cities=[
        [name, *project([lon], [lat])[0]] for name, lon, lat in cities
    ])


def build(raw):
    ASSETS.mkdir(exist_ok=True)
    schools = pd.read_csv(ROOT / 'data/schools.csv', dtype={'school_id': str}).sort_values('school_id')
    schools = schools[schools.coordinate_status.eq('valid')].reset_index(drop=True)
    geography = boundaries(raw)
    if set(schools.county) != set(geography['counties']):
        raise ValueError('County names differ between school and boundary data')
    xy = project(schools.longitude, schools.latitude)
    records = [[row.school_id, row.name, row.county, row.district, *point]
               for row, point in zip(schools.itertuples(), xy)]
    datasets = {}
    def add(frame, prefix, field, columns):
        for (period, threshold), group in frame.groupby([field, 'threshold_f']):
            series = group.set_index('school_id')[columns].reindex(schools.school_id).round(2)
            key = f'{prefix}/{period}/{int(threshold)}'
            datasets[key] = series.astype(object).where(series.notna(), None).values.tolist()

    history = pd.read_parquet(ROOT / 'data/annual_heat_metrics.parquet')
    recent = pd.read_parquet(ROOT / 'data/recent_prism/school_heat_metrics.parquet')
    observed_columns = ['hot_days_observed', 'longest_hot_run_days']
    for source, key in [('PRISM-4km-bulk', 'prism'), ('Daymet-V4R1', 'daymet')]:
        history_source = history[history.source.eq(source)]
        add(history_source, key, 'school_year', observed_columns)
    add(recent, 'prism', 'school_year', observed_columns)
    projected = pd.read_parquet(ROOT / 'data/projections/school_heat_projections.parquet')
    add(projected, 'future', 'scenario', [
        'projected_hot_days_median', 'projected_longest_hot_run_days_median',
        'projected_hot_days_min', 'projected_hot_days_max', 'baseline_hot_days',
    ])
    observed_through = {row.school_year: str(row.observed_through) for row in
                        recent.loc[~recent.complete_school_year].drop_duplicates('school_year').itertuples()}
    reference_period, future_period = projected[['reference_period', 'future_period']].iloc[0]
    write('counties.json', geography)
    write('schools.json', dict(schools=records, datasets=datasets, partial=observed_through,
                               reference_period=reference_period, future_period=future_period))
    print(f'Exported {len(records):,} schools and {len(datasets)} dashboard views.')


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--county-zip', type=Path)
    file = parser.parse_args().county_zip
    if file:
        build(file.read_bytes())
    else:
        with urlopen(CENSUS_URL, timeout=90) as response:
            build(response.read())

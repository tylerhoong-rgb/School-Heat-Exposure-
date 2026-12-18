"""Extract monthly LOCA2-Hybrid Tmax at the California school coordinates."""
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from itertools import product

import numpy as np
import pandas as pd

from backfill import ROOT, fetch

BASE_URL = 'https://cadcat.s3.amazonaws.com/loca2/ucsd'
MODELS = ('access-cm2', 'mpi-esm1-2-hr', 'ec-earth3')
SCENARIOS = ('ssp245', 'ssp370')
MEMBER = 'r1i1p1f1'
LAST_MONTH = '2055-06'
OUTPUT = ROOT / 'data/projections'


def read_chunk(url, metadata, name, indexes):
    from numcodecs import get_codec

    info = metadata[f'{name}/.zarray']
    if info.get('filters') or info.get('order') != 'C':
        raise ValueError(f'Unsupported encoding for {name}')
    separator = info.get('dimension_separator', '.')
    key = separator.join(map(str, indexes))
    payload = fetch(f'{url}/{name}/{key}').content
    if info['compressor']:
        payload = get_codec(info['compressor']).decode(payload)
    return np.frombuffer(payload, dtype=info['dtype']).reshape(info['chunks'])


def extract(model, scenario, schools):
    url = f'{BASE_URL}/{model}/{scenario}/{MEMBER}/mon/tasmax/d03'
    metadata = fetch(f'{url}/.zmetadata').json()['metadata']
    attrs = metadata['tasmax/.zattrs']
    clock = metadata['time/.zattrs']
    if attrs['_ARRAY_DIMENSIONS'] != ['time', 'lat', 'lon'] or attrs['units'] != 'K':
        raise ValueError(f'Unexpected temperature dimensions or units: {url}')
    if clock.get('calendar') not in ('standard', 'gregorian', 'proleptic_gregorian'):
        raise ValueError(f'Unsupported calendar: {url}')
    unit, origin = clock['units'].split(' since ', 1)
    if unit != 'days':
        raise ValueError(f'Unsupported time unit: {url}')
    time = read_chunk(url, metadata, 'time', (0,))
    months = (pd.Timestamp(origin) + pd.to_timedelta(time, unit='D')).to_period('M')
    months = months[months <= LAST_MONTH]
    if not months.equals(pd.period_range('2015-01', LAST_MONTH, freq='M')):
        raise ValueError(f'Missing or unexpected LOCA2 months: {url}')
    lat = read_chunk(url, metadata, 'lat', (0,))
    lon = read_chunk(url, metadata, 'lon', (0,))
    longitude = schools.longitude.to_numpy()
    if lon.min() >= 0:
        longitude = longitude % 360
    latitude = schools.latitude.to_numpy()
    closest_y = np.abs(lat[:, None] - latitude).argmin(axis=0)
    closest_x = np.abs(lon[:, None] - longitude).argmin(axis=0)

    # Consider adjacent land cells for schools near coastal grid boundaries.
    offsets = np.array(list(product(range(-2, 3), repeat=2)))
    y = np.clip(closest_y[:, None] + offsets[:, 0], 0, len(lat) - 1)
    x = np.clip(closest_x[:, None] + offsets[:, 1], 0, len(lon) - 1)
    distance = np.hypot((lat[y] - latitude[:, None]) * 111.2,
                        (lon[x] - longitude[:, None]) * 111.2 * np.cos(np.radians(latitude[:, None])))
    shape = metadata['tasmax/.zarray']['chunks']
    time_chunk, y_chunk, x_chunk = shape
    spatial_chunks = np.unique(np.column_stack((y.ravel() // y_chunk, x.ravel() // x_chunk)), axis=0)
    candidates = np.full((len(months), *y.shape), np.nan, dtype=np.float32)
    for row, col in spatial_chunks:
        mask = (y // y_chunk == row) & (x // x_chunk == col)
        for start in range(0, len(months), time_chunk):
            values = read_chunk(url, metadata, 'tasmax', (start // time_chunk, row, col))
            count = min(time_chunk, len(months) - start)
            candidates[start:start + count, mask] = values[:count, y[mask] % y_chunk, x[mask] % x_chunk]

    valid = np.isfinite(candidates).all(axis=0) & (distance <= 10)
    best = np.where(valid, distance, np.inf).argmin(axis=1)
    indices = np.arange(len(schools))
    complete = valid[indices, best]
    if not complete.all():
        raise ValueError(f'{model}/{scenario}: {(~complete).sum()} schools lack complete land cells within 10 km')
    selected = candidates[:, indices, best].T - 273.15
    if not ((selected >= -90) & (selected <= 65)).all():
        raise ValueError(f'Unexpected LOCA2 Tmax values: {url}')

    time_frame = pd.DataFrame({'month': months.month, 'year': months.year}, index=months)
    time_frame['school_year'] = time_frame.year - (time_frame.month < 8).astype(int)
    groups = {
        'reference': (2015, 2024), 'calibration': (2015, 2020),
        'holdout': (2021, 2024), 'future': (2035, 2054),
    }
    frames = []
    for period, (first, last) in groups.items():
        for month in (8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6):
            mask = (time_frame.month == month) & time_frame.school_year.between(first, last)
            if mask.sum() != last - first + 1:
                raise ValueError(f'Incomplete monthly input for {period}')
            frames.append(pd.DataFrame({
                'school_id': schools.school_id, 'model': model, 'scenario': scenario,
                'member': MEMBER, 'period': period, 'month': month,
                'tmax_c': selected[:, mask.to_numpy()].mean(axis=1),
                'grid_distance_km': distance[indices, best],
                'grid_latitude': lat[y[indices, best]], 'grid_longitude': lon[x[indices, best]],
                'source_url': url,
            }))
    print(f'Extracted {model}/{scenario} for {len(schools):,} schools', flush=True)
    return pd.concat(frames, ignore_index=True)


def main():
    schools = pd.read_csv(ROOT / 'data/schools.csv', dtype={'school_id': str})
    with ThreadPoolExecutor(max_workers=2) as pool:
        runs = list(pool.map(lambda pair: extract(*pair, schools), product(MODELS, SCENARIOS)))
    OUTPUT.mkdir(parents=True, exist_ok=True)
    pd.concat(runs, ignore_index=True).to_parquet(OUTPUT / 'loca2_monthly_tmax.parquet', index=False,
                                                compression='zstd')


if __name__ == '__main__':
    main()

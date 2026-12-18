"""Pack the School-Heat-Exposure tables into small files a browser can load.

python tools/build_data.py --source ../School-Heat-Exposure- --counties cb_2025_us_county_500k.zip
Needs: duckdb pandas numpy pyshp pyproj shapely
Every number on the site comes out of this script. Nothing is simulated.
"""
import argparse, json
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
import duckdb
import numpy as np
import pandas as pd
import shapefile
from pyproj import Transformer
from shapely.geometry import LineString, MultiPoint, Point, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree

ap = argparse.ArgumentParser()
ap.add_argument('--source', type=Path, required=True)
ap.add_argument('--counties', type=Path, required=True)
a = ap.parse_args()
SRC, OUT = a.source / 'data', Path(__file__).resolve().parents[1] / 'data'
(OUT / 'daily').mkdir(parents=True, exist_ok=True)
PRISM, DAYMET, THR = 'PRISM-4km-bulk', 'Daymet-V4R1', [90, 95, 100]
tf = Transformer.from_crs('EPSG:4269', 'EPSG:3310', always_xy=True)
def xy(lon, lat):
    x, y = tf.transform(lon, lat)
    return np.asarray(x) / 1000, -np.asarray(y) / 1000
db = duckdb.connect()
q = lambda s: db.sql(s).df()
compact = lambda o: json.dumps(o, separators=(',', ':'), ensure_ascii=False, allow_nan=False)

# ---- county shapes (km, y down)
counties, polys = {}, []
with ZipFile(BytesIO(a.counties.read_bytes())) as z:
    stem = next(n[:-4] for n in z.namelist() if n.endswith('.shp'))
    with shapefile.Reader(shp=BytesIO(z.read(stem + '.shp')), dbf=BytesIO(z.read(stem + '.dbf'))) as r:
        for e in r.iterShapeRecords():
            if e.record['STATEFP'] != '06': continue
            rings, pts = [], e.shape.points
            for i, j in zip(e.shape.parts, list(e.shape.parts[1:]) + [len(pts)]):
                X, Y = xy(*zip(*pts[i:j]))
                ring = [(round(float(u), 1), round(float(v), 1)) for u, v in zip(X, Y)]
                ring = [p for k, p in enumerate(ring) if k == 0 or p != ring[k - 1]]
                if len(ring) > 3:
                    rings.append(ring); polys.append(Polygon(ring).buffer(0))
            counties[e.record['NAME']] = rings
assert len(counties) == 58
state = unary_union(polys)

# ---- schools
s = pd.read_csv(SRC / 'schools.csv', dtype={'school_id': str}).sort_values('school_id').reset_index(drop=True)
assert s.coordinate_status.eq('valid').all()
cell = q(f"select school_id, cell_id from '{SRC}/school_cells.csv' where source='{PRISM}'")
cell['school_id'] = cell.school_id.astype(str).str.zfill(14)
s = s.merge(cell, on='school_id', validate='1:1')
cells = sorted(s.cell_id.unique()); ci = {c: i for i, c in enumerate(cells)}
X, Y = xy(s.longitude, s.latitude)
kids = q(f"select school_id, enrollment_total e from '{SRC}/demographics/annual_demographics.parquet' where school_year='2024-25'").set_index('school_id').e.reindex(s.school_id)

# distance to salt water: shoreline = state outline minus its land borders
bx, by = xy([-124.3, -120, -120, -114.63, -114.0, -114.3, -114.72, -117.12], [42, 42, 39, 35, 34.3, 33.4, 32.72, 32.534])
border = LineString(list(zip(bx, by)))
shore = []
for g in getattr(state, 'geoms', [state]):
    for p in g.exterior.coords:
        if border.distance(Point(p)) > 25 or (p[1] > 560 and p[0] < 275): shore.append(p)
tree = STRtree([Point(p) for p in shore])
pts = [Point(p) for p in zip(X, Y)]
near = tree.geometries[tree.nearest(pts)]
miles = np.array([p.distance(n) for p, n in zip(pts, near)]) * 0.621371

cn, dn = sorted(counties), sorted(s.district.unique())
assert set(s.county) == set(cn)
cities = [('Sacramento', -121.49, 38.58, 1), ('San Francisco', -122.42, 37.77, 1), ('Fresno', -119.79, 36.74, 1),
  ('Los Angeles', -118.24, 34.05, 1), ('San Diego', -117.16, 32.72, 1), ('Redding', -122.39, 40.59, 1), ('Bakersfield', -119.02, 35.37, 1),
  ('Eureka', -124.16, 40.80, 1), ('Palm Springs', -116.55, 33.83, 1), ('San Jose', -121.89, 37.34, 2), ('Oakland', -122.27, 37.80, 2),
  ('Stockton', -121.29, 37.96, 2), ('Modesto', -120.99, 37.64, 2), ('Monterey', -121.89, 36.60, 1), ('Santa Barbara', -119.70, 34.42, 2),
  ('Riverside', -117.40, 33.95, 2), ('Long Beach', -118.19, 33.77, 2), ('Anaheim', -117.91, 33.84, 2), ('El Centro', -115.56, 32.79, 2),
  ('Chico', -121.84, 39.73, 2), ('Santa Rosa', -122.71, 38.44, 2), ('San Luis Obispo', -120.66, 35.28, 2), ('Lancaster', -118.14, 34.69, 2),
  ('Bishop', -118.40, 37.36, 2), ('Visalia', -119.29, 36.33, 2), ('Blythe', -114.59, 33.61, 2), ('Alturas', -120.54, 41.49, 2)]

# ---- yearly numbers. PRISM is one value per grid cell; Daymet and the projections are one per school.
years = [r[0] for r in db.sql(f"select distinct school_year from '{SRC}/annual_heat_metrics.parquet' order by 1").fetchall()]
recent = [r[0] for r in db.sql(f"select distinct school_year from '{SRC}/recent_prism/school_heat_metrics.parquet' order by 1").fetchall()]
def u8(v, name):
    v = np.rint(np.asarray(v, float)); assert np.isfinite(v).all() and v.min() >= 0 and v.max() <= 255, name
    return v.astype(np.uint8)
blob = []
for y in years + recent:
    f = f'{SRC}/annual_heat_metrics.parquet' if y in years else f'{SRC}/recent_prism/school_heat_metrics.parquet'
    for t in THR:
        g = q(f"select cell_id, min(hot_days_observed) h, max(hot_days_observed) h2, max(longest_hot_run_days) r from '{f}' where source='{PRISM}' and school_year='{y}' and threshold_f={t} group by 1").set_index('cell_id').reindex(cells)
        assert (g.h == g.h2).all()
        blob += [u8(g.h, y), u8(g.r, y)]
(OUT / 'prism.bin').write_bytes(b''.join(b.tobytes() for b in blob))
blob = []
for y in years:
    for t in THR:
        g = q(f"select school_id, hot_days_observed h, longest_hot_run_days r from '{SRC}/annual_heat_metrics.parquet' where source='{DAYMET}' and school_year='{y}' and threshold_f={t}").set_index('school_id').reindex(s.school_id)
        blob += [u8(g.h, y), u8(g.r, y)]
(OUT / 'daymet.bin').write_bytes(b''.join(b.tobytes() for b in blob))
blob = []
for sc in ['ssp245', 'ssp370']:
    for t in THR:
        g = q(f"select * from '{SRC}/projections/school_heat_projections.parquet' where scenario='{sc}' and threshold_f={t}").set_index('school_id').reindex(s.school_id)
        for c in ['projected_hot_days_median', 'projected_longest_hot_run_days_median', 'projected_hot_days_min', 'projected_hot_days_max', 'baseline_hot_days']:
            blob.append(u8(g[c], c))
(OUT / 'future.bin').write_bytes(b''.join(b.tobytes() for b in blob))

# ---- daily highs, whole degrees F rounded DOWN so that "stored >= 95" means exactly "reached 95F"
daily, extra = {}, []
m = np.frombuffer((OUT / 'prism.bin').read_bytes(), np.uint8).reshape(len(years + recent), 3, 2, len(cells))
for k, y in enumerate(years + recent):
    y0 = int(y[:4])
    files = [f for f in [f'{SRC}/historical/{PRISM}/{y0}.parquet', f'{SRC}/historical/{PRISM}/{y0+1}.parquet'] if Path(f).exists()] if y in years else [f'{SRC}/recent_prism/temperature.parquet']
    d = q(f"select cell_id, cast(date as date) as date, tmax_c, tmin_c from read_parquet({files}) where cast(date as date) between date '{y0}-08-01' and date '{y0+1}-06-30'")
    p = d.pivot(index='date', columns='cell_id', values='tmax_c')[cells].sort_index()
    assert p.notna().all().all() and (np.diff(pd.to_datetime(p.index)).astype('timedelta64[D]').astype(int) == 1).all()
    f = np.floor(np.round(p.values.astype(float), 2) * 1.8 + 32 + 1e-6)
    for j, t in enumerate(THR): assert ((f >= t).sum(0) == m[k, j, 0]).all(), (y, t)   # must equal the published counts
    (OUT / 'daily' / f'{y}.bin').write_bytes(np.clip(f + 60, 0, 255).astype(np.uint8).tobytes())
    # hot spells = runs of 3+ hot days; must equal the published counts
    pub = q(f"select cell_id, threshold_f, max(hot_spell_events_observed) n from '{SRC}/{'annual_heat_metrics' if y in years else 'recent_prism/school_heat_metrics'}.parquet' where source='{PRISM}' and school_year='{y}' group by 1,2")
    for t in THR:
        run, n = np.zeros(len(cells), int), np.zeros(len(cells), int)
        for row in f >= t:
            run = np.where(row, run + 1, 0); n += run == 3
        assert (n == pub[pub.threshold_f == t].set_index('cell_id').n.reindex(cells).values).all(), ('spells', y, t)
        extra.append(u8(n, 'spells'))
    low = d.pivot(index='date', columns='cell_id', values='tmin_c')[cells].sort_index()
    assert low.notna().all().all()
    low = np.floor(np.round(low.values.astype(float), 2) * 1.8 + 32 + 1e-6)
    extra += [u8((low >= 68).sum(0), 'warm nights'), u8(low.max(0), 'warmest night')]
    daily[y] = dict(start=f'{y0}-08-01', days=len(p))

(OUT / 'extra.bin').write_bytes(b''.join(b.tobytes() for b in extra))

# ---- grown-ups' page: family income quarters
eq = q(f"""select school_year y, qt, avg(h) h, count(*) n from (select school_year, ntile(4) over(partition by school_year order by frpm_fraction, school_id) qt, hot_days_observed h
 from '{SRC}/school_heat_profiles.parquet' where source='{PRISM}' and threshold_f=95 and frpm_fraction is not null) group by 1,2 order by 1,2""")
equity = {y: [round(v, 1) for v in g.h] for y, g in eq.groupby('y')}

core = dict(counties=cn, districts=dn, years=years + recent, partial={'2026-27': '2026-12-16'}, daymetYears=years, cells=len(cells), daily=daily,
  id=list(s.school_id), name=list(s.name), c=[cn.index(v) for v in s.county], d=[dn.index(v) for v in s.district], cell=[ci[v] for v in s.cell_id],
  x=[round(float(v), 2) for v in X], y=[round(float(v), 2) for v in Y], kids=[None if pd.isna(v) else int(v) for v in kids],
  sea=[round(float(v)) for v in miles], cities=[[n, *[round(float(v), 1) for v in xy(lo, la)], r] for n, lo, la, r in cities], equity=equity)
(OUT / 'core.json').write_text(compact(core))
(OUT / 'land.json').write_text(compact(dict(counties={k: [[c for p in r for c in p] for r in v] for k, v in counties.items()},
  outline=[[round(c, 1) for p in g.simplify(3).exterior.coords for c in p] for g in getattr(state, 'geoms', [state]) if g.area > 100])))
h = m[-2, 1, 0][np.array(core['cell'])]
print('daily counts match published metrics for every year, threshold and cell')
print('corr(miles to sea, hot days 2025-26):', np.corrcoef(miles, h)[0, 1], '| <10mi mean', h[miles < 10].mean(), '| >50mi mean', h[miles > 50].mean())
for n in ['Ruby Bridges Elementary', 'Avalon K-12', 'Brawley', 'Needles']: print(n, [(core['name'][i], core['sea'][i]) for i in range(len(h)) if n.split()[0] in core['name'][i]][:3])

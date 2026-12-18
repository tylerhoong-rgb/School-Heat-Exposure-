"""California school daily raster extraction and explicit-period heat metrics."""
import argparse
import csv
from datetime import date, datetime, timedelta, timezone
import hashlib
import io
import json
import math
from pathlib import Path
import sqlite3
import sys
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent
CDE_URL = 'https://sd.cde.ca.gov/schooldirectory/report?rid=dl1&tp=txt'


def connect(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.executescript((ROOT / 'schema.sql').read_text())
    return db


def digest(data):
    return hashlib.sha256(data).hexdigest()


def download(url, path, refresh=False):
    path = Path(path)
    if path.exists() and not refresh:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'SchoolHeatResearch/0.1'})
            with urllib.request.urlopen(req, timeout=90) as response:
                payload = response.read()
            temporary = path.with_suffix(path.suffix + '.part')
            temporary.write_bytes(payload)
            temporary.replace(path)
            return path
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def load_schools(db, path):
    """CDE elementary SOC 60 and 61, active, including charter schools."""
    raw = Path(path).read_bytes()
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp1252')
    reader = csv.DictReader(io.StringIO(text), delimiter='\t')
    required = {'CDSCode', 'School', 'StatusType', 'SOC', 'Latitude', 'Longitude'}
    if not required.issubset(reader.fieldnames or []):
        raise ValueError('Not a CDE public-school directory TSV: required columns missing')
    rows = []
    for r in reader:
        if r['StatusType'].strip() != 'Active' or r['SOC'].strip() not in {'60', '61'}:
            continue
        school_id = r['CDSCode'].strip()
        if len(school_id) != 14 or not school_id.isdigit() or school_id.endswith('0000000'):
            raise ValueError(f'Invalid school CDS code: {school_id}')
        try:
            lat, lon = float(r['Latitude']), float(r['Longitude'])
            valid = math.isfinite(lat) and math.isfinite(lon) and 32 <= lat <= 42.1 and -125 <= lon <= -114
        except ValueError:
            valid = False
        if not valid:
            lat, lon = None, None
        rows.append((school_id, r['School'], r.get('County',''), r.get('District',''),
                     lat, lon, r['SOC'], r['StatusType'],
                     'valid' if valid else 'missing_or_outside_CA_bounds', digest(raw)))
    if not rows:
        raise ValueError('No active elementary schools found')
    if db.execute('SELECT COUNT(*) FROM schools').fetchone()[0]:
        old = {r[0] for r in db.execute('SELECT DISTINCT directory_sha256 FROM schools')}
        if old != {digest(raw)}:
            raise ValueError('Directory snapshot changed. Use a new database to preserve school geography provenance.')
    with db:
        db.executemany('INSERT OR IGNORE INTO schools VALUES (?,?,?,?,?,?,?,?,?,?)', rows)
    return len(rows)


def extract(db, path, source, variable, day, url='', units='C', status='unknown', retrieved=None):
    import numpy as np
    import rasterio
    from rasterio.warp import transform
    date.fromisoformat(day)
    if variable not in ('tmin','tmax') or units not in ('C','F','K'):
        raise ValueError('Expected tmin/tmax and C/F/K')
    schools = db.execute('SELECT * FROM schools ORDER BY school_id').fetchall()
    if not schools:
        raise ValueError('Load schools first')
    raw = Path(path).read_bytes()
    sha = digest(raw)
    if db.execute('SELECT 1 FROM assets WHERE source=? AND variable=? AND date=? AND sha256=?',
                  (source,variable,day,sha)).fetchone():
        return 0
    # GDAL reads the raster inside the archive without unpacking untrusted paths.
    raster_path = str(Path(path).resolve())
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z:
            candidates = [n for n in z.namelist() if n.lower().endswith(('.tif','.tiff','.bil'))]
        if len(candidates) != 1:
            raise ValueError('Expected exactly one daily temperature raster in ZIP')
        raster_path = f'/vsizip/{raster_path}/{candidates[0]}'
    extracted = []
    with rasterio.open(raster_path) as ds:
        if not ds.crs or ds.count != 1:
            raise ValueError('Expected a georeferenced single-band daily raster')
        valid = [r for r in schools if r['coordinate_status'] == 'valid']
        xs, ys = transform('EPSG:4326', ds.crs, [r['longitude'] for r in valid], [r['latitude'] for r in valid]) if valid else ([], [])
        pixels = {}
        for r,x,y in zip(valid,xs,ys):
            row,col = ds.index(x,y)
            if 0 <= row < ds.height and 0 <= col < ds.width:
                pixels[r['school_id']] = (x,y,row,col)
        # Unique pixels avoid duplicate reads where schools share a cell.
        unique = {(p[2],p[3]): (p[0],p[1]) for p in pixels.values()}
        values = {}
        for key,value in zip(unique, ds.sample(list(unique.values()), masked=True)):
            v = value[0]
            quality = 'valid'
            if np.ma.is_masked(v) or not np.isfinite(v):
                v,quality = None,'nodata'
            else:
                v = float(v) * ds.scales[0] + ds.offsets[0]
                v = (v-32)*5/9 if units == 'F' else v-273.15 if units == 'K' else v
                if not -90 <= v <= 65:
                    v,quality = None,'outside_temperature_QC_range'
            values[key] = (v,quality)
        for r in schools:
            p = pixels.get(r['school_id'])
            if p:
                v,q = values[p[2],p[3]]
                extracted.append((r['school_id'],v,q,p[2],p[3]))
            else:
                extracted.append((r['school_id'],None,
                    'invalid_coordinates' if r['coordinate_status'] != 'valid' else 'outside_raster',None,None))
        metadata = (source,variable,day,url or str(path),sha,retrieved or datetime.now(timezone.utc).isoformat(),
                    units,ds.crs.to_string(),abs(ds.res[0]),abs(ds.res[1]),status)
    with db:
        asset_id = db.execute('INSERT INTO assets(source,variable,date,url,sha256,retrieved_utc,units,crs,resolution_x,resolution_y,provider_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)',metadata).lastrowid
        db.executemany('INSERT INTO observations VALUES (?,?,?,?,?,?)',
                       [(s,asset_id,v,q,row,col) for s,v,q,row,col in extracted])
    return len(extracted)


def days(start,end):
    start,end = date.fromisoformat(start),date.fromisoformat(end)
    if end < start:
        raise ValueError('End precedes start')
    for n in range((end-start).days+1):
        yield start + timedelta(days=n)


def summarize(records, calendar, threshold_f, run_length):
    threshold = (threshold_f-32)*5/9
    pairs = []
    maxima = []
    hot = 0
    run = longest = events = event_days = 0
    def close_run(length):
        return (1,length) if length >= run_length else (0,0)
    for d in calendar:
        r = records.get(d.isoformat(), {})
        tx,tn = r.get('tmax_c'),r.get('tmin_c')
        # Inverted pairs invalidate both variables for metrics, but raw values remain auditable.
        if tx is not None and tn is not None and tn > tx:
            tx = tn = None
        if tx is not None:
            maxima.append(tx)
        if tx is not None and tn is not None:
            pairs.append((tx+tn)/2)
        if tx is not None and tx >= threshold-1e-9:
            hot += 1
            run += 1
            longest = max(longest,run)
        else:
            e,n = close_run(run); events += e; event_days += n; run = 0
    e,n = close_run(run); events += e; event_days += n
    return dict(expected_days=len(calendar),valid_tmax_days=len(maxima),valid_pair_days=len(pairs),
                coverage_fraction=len(maxima)/len(calendar),hot_days_observed=hot if maxima else None,
                hot_day_fraction=hot/len(maxima) if maxima else None,
                mean_tmax_c=sum(maxima)/len(maxima) if maxima else None,
                mean_midpoint_temperature_c=sum(pairs)/len(pairs) if pairs else None,
                peak_tmax_c=max(maxima) if maxima else None,
                longest_hot_run_days=longest if maxima else None,
                hot_spell_events_observed=events if maxima else None,
                hot_spell_days_observed=event_days if maxima else None,
                complete_period=int(len(maxima)==len(calendar)))


def metrics(db,start,end,output,thresholds=(90,95,100),run_length=3):
    calendar = list(days(start,end))
    if run_length < 1 or not thresholds or any(not math.isfinite(t) for t in thresholds):
        raise ValueError('Require finite thresholds and positive run length')
    sources = [r[0] for r in db.execute('SELECT DISTINCT source FROM assets WHERE date BETWEEN ? AND ?', (start,end))]
    if not sources:
        raise ValueError('No raster observations for this period')
    # Materialize once: repeatedly evaluating the revision window per school is quadratic.
    db.execute('DROP TABLE IF EXISTS temp.metric_daily')
    db.execute('CREATE TEMP TABLE metric_daily AS SELECT * FROM daily_temperature WHERE date BETWEEN ? AND ?', (start,end))
    db.execute('CREATE INDEX metric_daily_school ON metric_daily(school_id,source)')
    output = Path(output); output.parent.mkdir(parents=True,exist_ok=True)
    with output.open('w',newline='',encoding='utf-8') as f:
        writer = None
        for school in db.execute('SELECT * FROM schools ORDER BY school_id'):
            for source in sources:
                records = {r['date']:dict(r) for r in db.execute('SELECT * FROM metric_daily WHERE school_id=? AND source=? AND date BETWEEN ? AND ?', (school['school_id'],source,start,end))}
                for t in thresholds:
                    result = dict(school_id=school['school_id'],school=school['name'],source=source,
                                  start=start,end=end,threshold_f=t,hot_spell_min_days=run_length)
                    result.update(summarize(records,calendar,t,run_length))
                    if writer is None:
                        writer=csv.DictWriter(f,fieldnames=list(result)); writer.writeheader()
                    writer.writerow(result)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--db',default='data/heat.sqlite')
    sub=p.add_subparsers(dest='command',required=True)
    s=sub.add_parser('schools'); s.add_argument('--file'); s.add_argument('--refresh',action='store_true')
    s=sub.add_parser('prism'); s.add_argument('--start',required=True); s.add_argument('--end',required=True)
    s.add_argument('--resolution',choices=['4km','800m'],default='4km'); s.add_argument('--refresh',action='store_true')
    s=sub.add_parser('raster'); s.add_argument('--file',required=True); s.add_argument('--source',required=True)
    s.add_argument('--variable',choices=['tmin','tmax'],required=True); s.add_argument('--date',required=True)
    s.add_argument('--units',choices=['C','F','K'],required=True); s.add_argument('--url',default='')
    s=sub.add_parser('metrics'); s.add_argument('--start',required=True); s.add_argument('--end',required=True)
    s.add_argument('--output',default='data/heat_metrics.csv'); s.add_argument('--thresholds',type=float,nargs='+',default=[90,95,100]); s.add_argument('--run-length',type=int,default=3)
    a=p.parse_args()
    with connect(a.db) as db:
        if a.command=='schools':
            path=a.file or download(CDE_URL,'data/raw/pubschls.txt',a.refresh)
            print(f'{load_schools(db,path)} active elementary schools loaded')
        elif a.command=='prism':
            failures=[]
            for day in days(a.start,a.end):
                for variable in ('tmin','tmax'):
                    stamp=day.strftime('%Y%m%d'); source=f'PRISM-{a.resolution}-AN'
                    url=f'https://services.nacse.org/prism/data/get/us/{a.resolution}/{variable}/{stamp}'
                    path=f'data/raw/prism_{a.resolution}_{variable}_{stamp}.zip'
                    try:
                        download(url,path,a.refresh)
                        retrieved=datetime.fromtimestamp(Path(path).stat().st_mtime,timezone.utc).isoformat()
                        n=extract(db,path,source,variable,day.isoformat(),url,'C','consult_provider_update_calendar',retrieved)
                        print(f'{day} {variable}: {n} observations',flush=True)
                    except Exception as e:
                        failures.append(dict(date=day.isoformat(),variable=variable,error=str(e)))
                        print(f'FAILED {day} {variable}: {e}',file=sys.stderr,flush=True)
            if failures:
                Path('data').mkdir(exist_ok=True)
                Path('data/failures.json').write_text(json.dumps(failures,indent=2))
                raise SystemExit(1)
        elif a.command=='raster':
            print(extract(db,a.file,a.source,a.variable,a.date,a.url,a.units))
        else:
            metrics(db,a.start,a.end,a.output,a.thresholds,a.run_length)
            print(a.output)

if __name__=='__main__':
    main()

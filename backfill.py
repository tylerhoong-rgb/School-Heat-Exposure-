"""Resumable public-provider historical collection. See HISTORICAL_DATA.md."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone, date, timedelta
from pathlib import Path
import argparse
import csv
import gzip
import hashlib
import io
import json
import sqlite3
import time
import threading
import urllib.parse

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import requests

ROOT=Path(__file__).resolve().parent
START=date(2014,8,1)
END=date(2025,6,30)
YEARS=list(range(2014,2026))
PRISM_RPC='https://prism.oregonstate.edu/explorer/dataexplorer/rpc.php'
DAYMET_API='https://daymet.ornl.gov/single-pixel/api/data'
LOCAL=threading.local()


def fetch(url,params=None,post=False):
    if not hasattr(LOCAL,'session'):
        LOCAL.session=requests.Session()
        LOCAL.session.headers['User-Agent']='SchoolHeatResearch/0.2'
    for attempt in range(4):
        try:
            r=LOCAL.session.post(url,data=params,timeout=180) if post else LOCAL.session.get(url,params=params,timeout=180)
            if r.status_code==429:
                time.sleep(min(float(r.headers.get('Retry-After',30)),60));continue
            r.raise_for_status()
            return r
        except requests.RequestException:
            if attempt==3: raise
            time.sleep(2**attempt)
    raise RuntimeError('Provider rate limit; resume later')


def write_json(path,obj):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix(path.suffix+'.part');temp.write_text(json.dumps(obj,indent=2));temp.replace(path)


def record_response(path,content,url,params=None):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix('.part');temp.write_bytes(gzip.compress(content));temp.replace(path)
    write_json(path.with_suffix('.json'),dict(url=url,parameters=params,sha256=hashlib.sha256(content).hexdigest(),
               retrieved_utc=datetime.now(timezone.utc).isoformat(),bytes=len(content)))


def school_map(raster):
    import rasterio
    import zipfile
    c=sqlite3.connect(ROOT/'data/heat.sqlite');c.row_factory=sqlite3.Row
    schools=[dict(r) for r in c.execute('SELECT * FROM schools ORDER BY school_id')]
    path=Path(raster).resolve()
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z: name=next(n for n in z.namelist() if n.endswith('.tif'))
        path=f'/vsizip/{path}/{name}'
    result=[]
    with rasterio.open(path) as ds:
        for s in schools:
            if s['coordinate_status']!='valid':continue
            row,col=ds.index(s['longitude'],s['latitude'])
            result.append(dict(school_id=s['school_id'],source='PRISM-4km-bulk',cell_id=f'p{row}_{col}',
                               latitude=s['latitude'],longitude=s['longitude']))
            key=hashlib.sha256(f"{s['latitude']},{s['longitude']}".encode()).hexdigest()[:16]
            result.append(dict(school_id=s['school_id'],source='Daymet-V4R1',cell_id=f'd{key}',
                               latitude=s['latitude'],longitude=s['longitude']))
    frame=pd.DataFrame(result)
    frame.to_csv(ROOT/'data/school_cells.csv',index=False)
    return frame


def daymet_dates(frame):
    years=pd.to_numeric(frame['year']).astype(int)
    yday=pd.to_numeric(frame['yday']).astype(int)
    if not yday.between(1,365).all():raise ValueError('Invalid Daymet day-of-year')
    return pd.to_datetime(years.astype(str)+'-01-01')+pd.to_timedelta(yday-1,unit='D')


def parse_daymet(raw,cell):
    text=raw.decode('utf-8-sig')
    lines=text.splitlines();start=next(i for i,s in enumerate(lines) if s.startswith('year,yday,'))
    frame=pd.read_csv(io.StringIO('\n'.join(lines[start:])))
    if len(frame)!=len(YEARS)*365:raise ValueError(f'Incomplete Daymet response: {len(frame)} rows')
    out=pd.DataFrame({'cell_id':cell,'date':daymet_dates(frame),
        'tmin_c':pd.to_numeric(frame['tmin (deg c)'],errors='coerce'),
        'tmax_c':pd.to_numeric(frame['tmax (deg c)'],errors='coerce')})
    if set(frame['year'].astype(int))!=set(YEARS):raise ValueError('Daymet returned unexpected years')
    if out.date.duplicated().any():raise ValueError('Duplicate Daymet date')
    return clean(out)


def clean(out, start=START, end=END):
    out=out[(out.date>=pd.Timestamp(start))&(out.date<=pd.Timestamp(end))].copy()
    for name in ['tmin_c','tmax_c']:
        out.loc[~out[name].between(-90,65),name]=np.nan
    invalid=out.tmin_c>out.tmax_c
    out.loc[invalid,['tmin_c','tmax_c']]=np.nan
    out['tmin_c']=out.tmin_c.astype('float32');out['tmax_c']=out.tmax_c.astype('float32')
    return out


def collect_daymet(cache,workers=4):
    cells=pd.read_csv(ROOT/'data/school_cells.csv',dtype={'school_id':str})
    cells=cells[cells.source=='Daymet-V4R1'].drop_duplicates('cell_id')
    target=cache/'daymet';target.mkdir(parents=True,exist_ok=True)
    def job(r):
        path=target/f'{r.cell_id}.csv.gz'
        if path.exists() and path.with_suffix('.json').exists():
            parse_daymet(gzip.decompress(path.read_bytes()),r.cell_id)
            return 'cached'
        params=dict(lat=r.latitude,lon=r.longitude,vars='tmax,tmin',years=','.join(map(str,YEARS)))
        response=fetch(DAYMET_API,params)
        parse_daymet(response.content,r.cell_id)
        record_response(path,response.content,response.url,params)
        return 'downloaded'
    run_jobs(list(cells.itertuples(index=False)),job,workers,cache/'daymet_progress.json')


def parse_prism(raw,expected_cells,start,end):
    lines=raw.decode('utf-8-sig').splitlines();i=next(i for i,s in enumerate(lines) if s.startswith('Name,Longitude,'))
    f=pd.read_csv(io.StringIO('\n'.join(lines[i:])))
    f=f.rename(columns={'Name':'cell_id','Date':'date','tmin (degrees C)':'tmin_c','tmax (degrees C)':'tmax_c'})
    f['date']=pd.to_datetime(f.date)
    if set(f.cell_id)!=set(expected_cells):raise ValueError('PRISM response cell IDs do not match request')
    if len(f)!=len(expected_cells)*(date.fromisoformat(end)-date.fromisoformat(start)).days+len(expected_cells):
        raise ValueError('PRISM response dates are incomplete')
    expected_dates=set(pd.date_range(start,end))
    if set(f.date)!=expected_dates:raise ValueError('PRISM date coverage does not match request')
    if f.duplicated(['cell_id','date']).any():raise ValueError('Duplicate PRISM cell/date')
    if any('Grid Cell Interpolation: On' in line for line in lines[:i]):
        raise ValueError('PRISM response unexpectedly uses interpolation')
    return clean(f[['cell_id','date','tmin_c','tmax_c']], start, end)


def prism_jobs(first_day, last_day):
    cells=pd.read_csv(ROOT/'data/school_cells.csv',dtype={'school_id':str})
    cells=cells[cells.source=='PRISM-4km-bulk'].drop_duplicates('cell_id').sort_values('cell_id')
    if first_day > last_day:
        raise ValueError('PRISM start date must precede or equal the end date')
    for year in range(first_day.year,last_day.year+1):
        start=max(first_day,date(year,1,1))
        end=min(last_day,date(year,12,31))
        for batch,offset in enumerate(range(0,len(cells),500)):
            yield year,batch,start,end,cells.iloc[offset:offset+500]


def collect_prism(cache,workers=1,first_day=START,last_day=END):
    jobs=list(prism_jobs(first_day,last_day))
    target=cache/'prism';target.mkdir(parents=True,exist_ok=True)
    def job(item):
        year,n,start,end,chunk=item;path=target/f'{year}_{n:02}.csv.gz'
        if path.exists() and path.with_suffix('.json').exists():
            parse_prism(gzip.decompress(path.read_bytes()),chunk.cell_id,start.isoformat(),end.isoformat())
            return 'cached'
        params=dict(call='pp/daily_timeseries_mp',proc='gridserv',lons='|'.join(chunk.longitude.astype(str)),
            lats='|'.join(chunk.latitude.astype(str)),names='|'.join(chunk.cell_id),spares='4km',interp='0',
            stats='tmin tmax',units='si',range='daily',start=start.strftime('%Y%m%d'),end=end.strftime('%Y%m%d'),stability='')
        # Persist the provider ticket so a restart resumes the original job instead of resubmitting.
        ticket_path=path.with_suffix('.ticket')
        if ticket_path.exists():ticket=ticket_path.read_text()
        else:
            reply=fetch(PRISM_RPC,params,True).json()
            if reply.get('errors'):raise ValueError(reply['errors'])
            ticket=reply['gricket'];ticket_path.write_text(ticket)
        began=time.monotonic()
        while True:
            reply=fetch(PRISM_RPC,dict(call='pp/checkup',proc='gridserv',gricket=ticket),True).json()
            if reply.get('errors'):raise ValueError(reply['errors'])
            if reply.get('result'):
                csv_name=reply['result']['csv'];break
            if time.monotonic()-began>3600:raise TimeoutError('PRISM ticket still processing; resume later')
            time.sleep(5)
        url='https://prism.oregonstate.edu/explorer/tmp/'+csv_name
        response=fetch(url)
        parse_prism(response.content,chunk.cell_id,start.isoformat(),end.isoformat())
        record_response(path,response.content,url,params)
        return 'downloaded'
    run_jobs(jobs,job,workers,cache/'prism_progress.json')


def run_jobs(jobs,job,workers,progress):
    state={'total':len(jobs),'completed':0,'failed':[]}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures={pool.submit(job,r):str(getattr(r,'cell_id',r[:2] if isinstance(r,tuple) else r)) for r in jobs}
        for f in as_completed(futures):
            try: f.result();state['completed']+=1
            except Exception as e:
                state['failed'].append({'job':futures[f],'error':str(e)})
                print('FAILED',state['failed'][-1],flush=True)
            write_json(progress,state)
            if state['completed']%25==0 or len(jobs)<100:
                print(f'{progress.stem}: {state["completed"]}/{len(jobs)} completed; {len(state["failed"])} failed',flush=True)
    if state['failed']:raise RuntimeError(f'{len(state["failed"])} jobs failed; inspect {progress}')


def export(cache):
    """Build partitioned cell/day Parquet, preserving checksums for every API response."""
    import duckdb
    temporary=cache/'parts';temporary.mkdir(exist_ok=True)
    cells=pd.read_csv(ROOT/'data/school_cells.csv',dtype={'school_id':str})
    for source,folder in [('Daymet-V4R1','daymet'),('PRISM-4km-bulk','prism')]:
        frames=[];part=0;manifest=[]
        paths=sorted((cache/folder).glob('*.csv.gz'))
        required=cells[cells.source==source].cell_id.nunique() if folder=='daymet' else 60
        if len(paths)!=required:raise ValueError(f'{source}: expected {required} responses, found {len(paths)}')
        for i,path in enumerate(paths):
            raw=gzip.decompress(path.read_bytes())
            if folder=='daymet':frame=parse_daymet(raw,path.name.split('.')[0])
            else:
                year,n=map(int,path.name.split('.')[0].split('_'))
                chunk=cells[cells.source==source].drop_duplicates('cell_id').sort_values('cell_id').iloc[n*500:(n+1)*500]
                frame=parse_prism(raw,chunk.cell_id,max(START,date(year,1,1)).isoformat(),min(END,date(year,12,31)).isoformat())
            frame['source']=source;frames.append(frame)
            meta=json.loads(path.with_suffix('.json').read_text());meta['response_id']=path.name
            manifest.append(meta)
            if len(frames)>=50 or i==len(paths)-1:
                combined=pd.concat(frames,ignore_index=True)
                pq.write_table(pa.Table.from_pandas(combined,preserve_index=False),temporary/f'{folder}_{part:04}.parquet',compression='zstd')
                frames=[];part+=1
        target=ROOT/'data/historical'/source;target.mkdir(parents=True,exist_ok=True)
        db=duckdb.connect();db.execute('SET threads=2')
        pattern=str(temporary/f'{folder}_*.parquet')
        for year in YEARS:
            dest=target/f'{year}.parquet'
            db.execute("COPY (SELECT cell_id,date::DATE AS date,tmin_c,tmax_c FROM read_parquet(?) WHERE year(date)=? ORDER BY cell_id,date) TO ? (FORMAT PARQUET,COMPRESSION ZSTD)",[pattern,year,str(dest)])
        write_json(ROOT/f'data/{folder}_provenance.json',manifest)
        print(source,'exported',flush=True)


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('command',choices=['map','daymet','prism','export'])
    p.add_argument('--cache',type=Path,default=ROOT.parent/'heat-cache');p.add_argument('--raster');p.add_argument('--workers',type=int)
    a=p.parse_args();a.cache.mkdir(parents=True,exist_ok=True)
    if a.command=='map':school_map(a.raster)
    elif a.command=='daymet':collect_daymet(a.cache,a.workers or 4)
    elif a.command=='prism':collect_prism(a.cache,a.workers or 1)
    else:export(a.cache)

if __name__=='__main__':main()

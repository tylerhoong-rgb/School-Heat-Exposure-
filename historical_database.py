"""Portable DuckDB views and annual metrics over the historical Parquet database."""
import argparse
import calendar
from datetime import date
from pathlib import Path
import sqlite3

import duckdb
import pandas as pd

ROOT=Path(__file__).resolve().parent
SOURCES=['PRISM-4km-bulk','Daymet-V4R1']


def open_database(root=ROOT, *, include_recent=True):
    root=Path(root).resolve()
    db=duckdb.connect();db.execute('SET threads=2')
    schools=pd.read_csv(root/'data/schools.csv',dtype={'school_id':str})
    mapping=pd.read_csv(root/'data/school_cells.csv',dtype={'school_id':str})
    db.register('_schools',schools);db.execute('CREATE TABLE schools AS SELECT * FROM _schools')
    db.register('_cells',mapping);db.execute('CREATE TABLE school_cells AS SELECT * FROM _cells')
    views=[]
    for source in SOURCES:
        path=str(root/'data/historical'/source/'*.parquet').replace("'","''")
        views.append(f"SELECT '{source}' AS source,* FROM read_parquet('{path}')")
    recent_path=root/'data/recent_prism/temperature.parquet'
    if include_recent and recent_path.exists():
        path=str(recent_path).replace("'","''")
        views.append(f"SELECT '{SOURCES[0]}' AS source,* FROM read_parquet('{path}')")
    db.execute('CREATE VIEW grid_daily AS '+' UNION ALL '.join(views))
    db.execute('''CREATE VIEW daily_temperature AS
        SELECT m.school_id,g.source,g.date,g.tmin_c,g.tmax_c
        FROM school_cells m JOIN grid_daily g USING(source,cell_id)''')
    demo=str(root/'data/demographics/annual_demographics.parquet').replace("'","''")
    if Path(root/'data/demographics/annual_demographics.parquet').exists():
        db.execute(f"CREATE VIEW annual_demographics AS SELECT * FROM read_parquet('{demo}')")
    annual=root/'data/annual_heat_metrics.parquet'
    if annual.exists():
        db.execute(f"CREATE VIEW annual_heat_metrics AS SELECT * FROM read_parquet('{str(annual).replace(chr(39),chr(39)*2)}')")
        db.execute('''CREATE VIEW school_heat_profiles AS
            SELECT h.*,d.* EXCLUDE(school_id,school_year)
            FROM annual_heat_metrics h LEFT JOIN annual_demographics d USING(school_id,school_year)''')
    recent_metrics=root/'data/recent_prism/school_heat_metrics.parquet'
    if include_recent and recent_metrics.exists():
        path=str(recent_metrics).replace("'","''")
        db.execute(f"CREATE VIEW recent_prism_heat_metrics AS SELECT * FROM read_parquet('{path}')")
    for table in ('school_heat_projections', 'heat_projections_by_model', 'loca2_temperature_comparison'):
        projection = root / 'data/projections' / f'{table}.parquet'
        if projection.exists():
            path = str(projection).replace("'", "''")
            db.execute(f"CREATE VIEW {table} AS SELECT * FROM read_parquet('{path}')")
    return db


def period_counts(year,source):
    start=date(year,8,1);end=date(year+1,6,30)
    gregorian=(end-start).days+1
    omitted=int(source=='Daymet-V4R1' and calendar.isleap(year))
    return gregorian,gregorian-omitted,omitted


def compute_metrics(db,start,end,thresholds=(90.,95.,100.)):
    """One row per represented cell/threshold; absence is never padded as a zero."""
    db.execute('DROP TABLE IF EXISTS period_daily')
    db.execute('CREATE TEMP TABLE period_daily AS SELECT * FROM grid_daily WHERE date BETWEEN ? AND ?', [start,end])
    threshold=pd.DataFrame({'threshold_f':thresholds})
    threshold['threshold_c']=(threshold.threshold_f-32)*5/9
    db.register('_thresholds',threshold)
    return db.execute('''
        WITH expanded AS (
          SELECT p.*,t.threshold_f,t.threshold_c FROM period_daily p CROSS JOIN _thresholds t
        ), averages AS (
          SELECT source,cell_id,threshold_f,COUNT(*) AS returned_days,
          COUNT(tmax_c) AS valid_tmax_days,COUNT(tmin_c) AS valid_tmin_days,
          COUNT(CASE WHEN tmax_c IS NOT NULL AND tmin_c IS NOT NULL THEN 1 END) AS valid_pair_days,
          AVG(tmax_c) AS mean_tmax_c,AVG(tmin_c) AS mean_tmin_c,
          AVG((tmax_c+tmin_c)/2) AS mean_midpoint_temperature_c,MAX(tmax_c) AS peak_tmax_c,
          SUM(CASE WHEN tmax_c>=threshold_c-1e-9 THEN 1 ELSE 0 END) AS hot_days_observed
          FROM expanded GROUP BY source,cell_id,threshold_f
        ), hot AS (
          SELECT *,CAST(date AS DATE)-CAST(ROW_NUMBER() OVER(PARTITION BY source,cell_id,threshold_f ORDER BY date) AS INTEGER) AS island
          FROM expanded WHERE tmax_c>=threshold_c-1e-9
        ), runs AS (
          SELECT source,cell_id,threshold_f,island,COUNT(*) AS length
          FROM hot GROUP BY source,cell_id,threshold_f,island
        ), spells AS (
          SELECT source,cell_id,threshold_f,MAX(length) AS longest_hot_run_days,
          COUNT(*) FILTER(WHERE length>=3) AS hot_spell_events_observed,
          SUM(CASE WHEN length>=3 THEN length ELSE 0 END) AS hot_spell_days_observed
          FROM runs GROUP BY source,cell_id,threshold_f
        )
        SELECT a.* EXCLUDE(hot_days_observed),
        CASE WHEN valid_tmax_days>0 THEN hot_days_observed END AS hot_days_observed,
        CASE WHEN valid_tmax_days>0 THEN COALESCE(longest_hot_run_days,0) END AS longest_hot_run_days,
        CASE WHEN valid_tmax_days>0 THEN COALESCE(hot_spell_events_observed,0) END AS hot_spell_events_observed,
        CASE WHEN valid_tmax_days>0 THEN COALESCE(hot_spell_days_observed,0) END AS hot_spell_days_observed
        FROM averages a LEFT JOIN spells USING(source,cell_id,threshold_f)
        ''').df()


def build_metrics():
    db=open_database()
    mapping=db.execute('SELECT school_id,source,cell_id FROM school_cells').df()
    annual=[]
    for year in range(2014,2025):
        start=f'{year}-08-01';end=f'{year+1}-06-30'
        f=compute_metrics(db,start,end)
        f['school_year']=f'{year}-{str(year+1)[-2:]}'
        f['start_date']=start;f['end_date']=end
        f['expected_gregorian_days']=f.source.map(lambda s:period_counts(year,s)[0])
        f['expected_source_days']=f.source.map(lambda s:period_counts(year,s)[1])
        f['source_calendar_omissions']=f.source.map(lambda s:period_counts(year,s)[2])
        f['coverage_fraction']=f.valid_tmax_days/f.expected_source_days
        f['hot_day_fraction']=f.hot_days_observed/f.valid_tmax_days.where(f.valid_tmax_days>0)
        f['complete_source_period']=f.valid_tmax_days.eq(f.expected_source_days)
        f['calendar_window']='August-June calendar days; not instructional days'
        annual.append(mapping.merge(f,on=['source','cell_id'],how='left',validate='m:m'))
        print(f['school_year'].iloc[0],len(annual[-1]),'school metric rows',flush=True)
    result=pd.concat(annual,ignore_index=True)
    if len(result)!=5842*11*2*3:raise ValueError('Annual metric school coverage changed')
    if result.duplicated(['school_id','source','school_year','threshold_f']).any():raise ValueError('Duplicate annual metrics')
    result.to_parquet(ROOT/'data/annual_heat_metrics.parquet',index=False,compression='zstd')
    # A compact CSV summary avoids repeating the entire daily database as text.
    result.groupby(['source','school_year','threshold_f']).agg(
      schools=('school_id','size'),complete_schools=('complete_source_period','sum'),
      mean_hot_days=('hot_days_observed','mean'),mean_coverage=('coverage_fraction','mean')
    ).to_csv(ROOT/'data/annual_heat_summary.csv')
    d=db.execute('SELECT * FROM annual_demographics').df()
    joined=result.merge(d,on=['school_id','school_year'],how='left',validate='m:1')
    joined.to_parquet(ROOT/'data/school_heat_profiles.parquet',index=False,compression='zstd')
    print('Joined heat/demographic profiles:',len(joined),flush=True)


def compare_sources():
    """Compute source differences on shared dates, including the Daymet calendar rule."""
    db=open_database()
    # Restrict PRISM to dates that exist in Daymet before summary or spell comparison.
    db.execute('ALTER VIEW grid_daily RENAME TO original_grid_daily')
    db.execute('''CREATE VIEW grid_daily AS SELECT * FROM original_grid_daily
      WHERE NOT (month(date)=12 AND day(date)=31 AND
        (year(date)%400=0 OR (year(date)%4=0 AND year(date)%100<>0)))''')
    mapping=db.execute('SELECT school_id,source,cell_id FROM school_cells').df()
    rows=[]
    for year in range(2014,2025):
        f=compute_metrics(db,f'{year}-08-01',f'{year+1}-06-30')
        f=mapping.merge(f,on=['source','cell_id'],validate='m:m')
        f['school_year']=f'{year}-{str(year+1)[-2:]}'
        rows.append(f)
    all_rows=pd.concat(rows,ignore_index=True)
    keys=['school_id','school_year','threshold_f']
    prism=all_rows[all_rows.source==SOURCES[0]].set_index(keys)
    daymet=all_rows[all_rows.source==SOURCES[1]].set_index(keys)
    joined=prism.join(daymet,lsuffix='_prism',rsuffix='_daymet',how='outer').reset_index()
    joined['hot_days_prism_minus_daymet']=joined.hot_days_observed_prism-joined.hot_days_observed_daymet
    joined['mean_tmax_prism_minus_daymet_c']=joined.mean_tmax_c_prism-joined.mean_tmax_c_daymet
    joined['shared_dates_rule']='Gregorian dates excluding December 31 in leap years; individual QC still applies'
    joined.to_parquet(ROOT/'data/source_comparison.parquet',index=False,compression='zstd')
    print('Source comparisons:',len(joined),flush=True)


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--build-metrics',action='store_true');p.add_argument('--compare-sources',action='store_true')
    p.add_argument('--sql');p.add_argument('--output',type=Path)
    a=p.parse_args()
    if a.build_metrics:build_metrics()
    if a.compare_sources:compare_sources()
    if a.sql:
        f=open_database().execute(a.sql).df()
        if a.output:f.to_csv(a.output,index=False)
        else:print(f.to_string(index=False))

if __name__=='__main__':main()

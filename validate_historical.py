"""Validate all delivered historical partitions and write a machine-readable audit."""
from datetime import date
from pathlib import Path
import hashlib
import json

import pandas as pd
from historical_database import ROOT,open_database,SOURCES,period_counts


def main():
    db=open_database(include_recent=False)
    report={'study_start':'2014-08-01','study_end':'2025-06-30','schools':5842,
            'school_years':11,'sources':{},'checks':{}}
    gregorian=(date(2025,6,30)-date(2014,8,1)).days+1
    for source in SOURCES:
        expected=gregorian-(3 if source=='Daymet-V4R1' else 0)
        stats=db.execute('''SELECT COUNT(*) AS grid_day_rows,COUNT(DISTINCT cell_id) AS locations,
          MIN(date)::VARCHAR AS first_date,MAX(date)::VARCHAR AS last_date,
          COUNT(*) FILTER(WHERE tmax_c IS NULL) AS missing_tmax,
          COUNT(*) FILTER(WHERE tmin_c IS NULL) AS missing_tmin,
          COUNT(*) FILTER(WHERE tmin_c>tmax_c) AS inverted_pairs
          FROM grid_daily WHERE source=?''',[source]).df().iloc[0].to_dict()
        stats={k:int(v) if hasattr(v,'item') else v for k,v in stats.items()}
        assert stats['grid_day_rows']==stats['locations']*expected,(source,stats)
        assert stats['inverted_pairs']==0
        assert stats['first_date']=='2014-08-01' and stats['last_date']=='2025-06-30'
        duplicate=db.execute('''SELECT COUNT(*) FROM (SELECT cell_id,date FROM grid_daily
          WHERE source=? GROUP BY cell_id,date HAVING COUNT(*)<>1)''',[source]).fetchone()[0]
        assert duplicate==0
        stats['expected_dates_per_location']=expected
        stats['school_day_rows']=db.execute('SELECT COUNT(*) FROM daily_temperature WHERE source=?',[source]).fetchone()[0]
        assert stats['school_day_rows']==5842*expected
        report['sources'][source]=stats
    annual=pd.read_parquet(ROOT/'data/annual_heat_metrics.parquet')
    demo=pd.read_parquet(ROOT/'data/demographics/annual_demographics.parquet')
    profiles=pd.read_parquet(ROOT/'data/school_heat_profiles.parquet')
    comparison=pd.read_parquet(ROOT/'data/source_comparison.parquet')
    assert len(annual)==5842*11*2*3
    assert len(demo)==5842*11 and not demo.duplicated(['school_id','school_year']).any()
    assert len(profiles)==len(annual) and len(comparison)==5842*11*3
    assert not annual.duplicated(['school_id','source','school_year','threshold_f']).any()
    assert (annual.hot_days_observed.le(annual.valid_tmax_days) | (annual.hot_days_observed.isna() & annual.valid_tmax_days.eq(0))).all()
    assert (annual.hot_spell_days_observed.le(annual.hot_days_observed) | (annual.hot_spell_days_observed.isna() & annual.hot_days_observed.isna())).all()
    assert annual.coverage_fraction.between(0,1).all()
    assert not (demo.frpm_count>demo.frpm_enrollment).any()
    report['annual_heat_metric_rows']=len(annual)
    report['annual_demographic_rows']=len(demo)
    report['joined_profile_rows']=len(profiles)
    report['cross_source_comparison_rows']=len(comparison)
    report['demographic_missing_frpm_rows']=int(demo.frpm_fraction.isna().sum())
    report['source_complete_school_metric_rows']=int(annual.complete_source_period.sum())
    report['checks']={k:'passed' for k in ['date_coverage','grid_date_uniqueness','school_date_coverage',
        'temperature_pair_order','annual_key_uniqueness','heat_count_bounds','demographic_join_cardinality','frpm_count_bounds']}
    files=[]
    for p in sorted((ROOT/'data').rglob('*.parquet')):
        if p.parent == ROOT/'data/recent_prism':
            continue
        files.append(dict(path=str(p.relative_to(ROOT)),bytes=p.stat().st_size,sha256=hashlib.sha256(p.read_bytes()).hexdigest()))
    report['parquet_files']=files
    (ROOT/'data/historical_validation.json').write_text(json.dumps(report,indent=2))
    print(json.dumps({k:v for k,v in report.items() if k!='parquet_files'},indent=2),flush=True)

if __name__=='__main__':main()

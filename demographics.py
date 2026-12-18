"""Harmonize CDE annual FRPM and Census Day enrollment for the fixed school cohort."""
from pathlib import Path
from datetime import datetime, timezone
import argparse
import hashlib
import json
import re
import sqlite3

import numpy as np
import pandas as pd

ROOT=Path(__file__).resolve().parent
RACE={'0':'not_reported','1':'american_indian_alaska_native','2':'asian','3':'pacific_islander',
      '4':'filipino','5':'hispanic_latino','6':'black','7':'white','9':'two_or_more'}
NEW_RACE={'RE_D':'not_reported','RE_I':'american_indian_alaska_native','RE_A':'asian',
          'RE_P':'pacific_islander','RE_F':'filipino','RE_H':'hispanic_latino','RE_B':'black',
          'RE_W':'white','RE_T':'two_or_more'}
YEARS=[f'{n}-{str(n+1)[-2:]}' for n in range(2014,2025)]


def numeric(values):
    # Suppression symbols, blanks and nonnumeric tokens stay missing.
    return pd.to_numeric(values,errors='coerce')


def cds(parts):
    return (parts[0].str.strip().str.zfill(2)+parts[1].str.strip().str.zfill(5)+parts[2].str.strip().str.zfill(7))


def strict_sum(values):
    return values.sum(min_count=len(values))


def old_enrollment(path,ids):
    f=pd.read_csv(path,sep='\t',dtype=str,keep_default_na=False)
    f=f[(f.ENR_TYPE=='C')&f.CDS_CODE.isin(ids)&f.ACADEMIC_YEAR.isin(YEARS)].copy()
    f['count']=numeric(f.ENR_TOTAL)
    f['race']=f.RACE_ETHNICITY.map(RACE)
    if f.race.isna().any():raise ValueError('Unknown CDE race code')
    f=f.rename(columns={'CDS_CODE':'school_id','ACADEMIC_YEAR':'school_year'})
    keys=['school_id','school_year']
    total=f.groupby(keys)['count'].agg(strict_sum).rename('enrollment_total')
    race=f.groupby(keys+['race'])['count'].agg(strict_sum).unstack('race').add_prefix('race_')
    gender=f.groupby(keys+['GENDER'])['count'].agg(strict_sum).unstack('GENDER').add_prefix('gender_')
    out=total.to_frame().join(race).join(gender).reset_index()
    out['enrollment_definition']='combined_primary_short_term_K12_TK_in_K_adults_excluded'
    out['enrollment_source']=path.name
    return out


def new_enrollment(path,ids):
    f=pd.read_csv(path,sep='\t',dtype=str,keep_default_na=False)
    f=f[f.AggregateLevel=='S'].copy()
    f['school_id']=cds([f.CountyCode,f.DistrictCode,f.SchoolCode])
    f=f[f.school_id.isin(ids)&f.AcademicYear.isin(YEARS)].copy()
    f=f.rename(columns={'AcademicYear':'school_year'})
    keys=['school_id','school_year']
    if f.duplicated(keys+['ReportingCategory']).any():raise ValueError('Duplicate CDE school/category totals')
    f['count']=numeric(f.TOTAL_ENR)
    total=f[f.ReportingCategory=='TA'].set_index(keys)['count'].rename('enrollment_total')
    r=f[f.ReportingCategory.isin(NEW_RACE)].copy();r['race']=r.ReportingCategory.map(NEW_RACE)
    race=r.pivot(index=keys,columns='race',values='count').add_prefix('race_')
    g=f[f.ReportingCategory.str.startswith('GN_')].copy();g['gender']=g.ReportingCategory.str[3:]
    gender=g.pivot(index=keys,columns='gender',values='count').add_prefix('gender_')
    out=total.to_frame().join(race).join(gender).reset_index()
    out['enrollment_definition']='combined_primary_short_term_TK_K12_includes_adults'
    out['enrollment_source']=path.name
    return out


def frpm(path,ids):
    x=pd.ExcelFile(path)
    sheet=next(s for s in x.sheet_names if 'school-level' in s.lower())
    f=pd.read_excel(x,sheet_name=sheet,header=1,dtype=str,keep_default_na=False)
    f.columns=[re.sub(r'\s+',' ',c).strip() for c in f.columns]
    f['school_id']=cds([f['County Code'],f['District Code'],f['School Code']])
    f=f[f.school_id.isin(ids)].copy()
    year=f['Academic Year'].str.replace('–','-',regex=False)
    f['school_year']=year.str[:4]+'-'+year.str[-2:]
    if not f.school_year.isin(YEARS).all():raise ValueError('Unexpected FRPM academic year')
    if f.duplicated(['school_id','school_year']).any():raise ValueError('Duplicate FRPM school/year')
    out=f[['school_id','school_year']].copy()
    for target,col in [('frpm_enrollment','Enrollment (K-12)'),('free_meal_count','Free Meal Count (K-12)'),
                       ('frpm_count','FRPM Count (K-12)'),('frpm_fraction_reported','Percent (%) Eligible FRPM (K-12)')]:
        out[target]=numeric(f[col])
    out['frpm_fraction']=out.frpm_count/out.frpm_enrollment.where(out.frpm_enrollment>0)
    invalid=(out.frpm_count<0)|(out.frpm_count>out.frpm_enrollment)
    if invalid.any():raise ValueError(f'Invalid FRPM counts in {path}')
    out['frpm_source']=path.name
    return out


def download_sources(cache):
    from backfill import fetch
    cache.mkdir(parents=True,exist_ok=True)
    names=['frpm1415.xls','frpm1516.xls','frpm1617.xls','frpm1718.xlsx','frpm1819.xlsx',
           'frpm1920.xlsx','frpm2021.xlsx','frpm2122_v2.xlsx','frpm2223.xlsx','frpm2324.xlsx','frpm2425.xlsx']
    urls=[('https://www.cde.ca.gov/ds/ad/documents/'+n,n) for n in names]
    urls += [('https://www3.cde.ca.gov/demo-downloads/enrsch/'+n,n) for n in
             ['enr201416-v2.txt','enr201719-v2.txt','enr202022-v2.txt']]
    urls += [('https://www3.cde.ca.gov/demo-downloads/census/'+n,n) for n in
             ['cdenroll2324-v2.txt','cdenroll2425.txt']]
    for url,name in urls:
        path=cache/name
        if not path.exists():
            response=fetch(url)
            temp=path.with_suffix(path.suffix+'.part');temp.write_bytes(response.content);temp.replace(path)


def main(cache):
    download_sources(cache)
    c=sqlite3.connect(ROOT/'data/heat.sqlite')
    schools=pd.read_sql_query('SELECT school_id,name,county,district FROM schools',c)
    ids=set(schools.school_id)
    enrollment=[];poverty=[];manifest=[]
    files=sorted(cache.glob('*.txt'))+sorted(cache.glob('frpm*.*'))
    for path in files:
        if path.name.startswith('enr'):
            result=old_enrollment(path,ids);enrollment.append(result)
            url='https://www3.cde.ca.gov/demo-downloads/enrsch/'+path.name
        elif path.name.startswith('cdenroll'):
            result=new_enrollment(path,ids);enrollment.append(result)
            url='https://www3.cde.ca.gov/demo-downloads/census/'+path.name
        else:
            result=frpm(path,ids);poverty.append(result)
            url='https://www.cde.ca.gov/ds/ad/documents/'+path.name
        manifest.append(dict(file_name=path.name,url=url,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                         downloaded_file_mtime_utc=datetime.fromtimestamp(path.stat().st_mtime,timezone.utc).isoformat(),
                         matched_rows=len(result)))
        print(path.name,len(result),'school/year rows',flush=True)
    enr=pd.concat(enrollment,ignore_index=True);frm=pd.concat(poverty,ignore_index=True)
    if enr.duplicated(['school_id','school_year']).any() or frm.duplicated(['school_id','school_year']).any():
        raise ValueError('Overlapping annual source files')
    base=schools.merge(pd.DataFrame({'school_year':YEARS}),how='cross')
    out=base.merge(enr,on=['school_id','school_year'],how='left',validate='1:1').merge(frm,on=['school_id','school_year'],how='left',validate='1:1')
    out['enrollment_record_available']=out.enrollment_source.notna()
    out['frpm_record_available']=out.frpm_source.notna()
    out['enrollment_value_available']=out.enrollment_total.notna()
    out['frpm_value_available']=out.frpm_fraction.notna()
    for name in RACE.values():
        col='race_'+name
        if col not in out:out[col]=np.nan
        out[col+'_fraction']=out[col]/out.enrollment_total.where(out.enrollment_total>0)
    if len(out)!=len(ids)*11:raise ValueError('School/year skeleton changed')
    target=ROOT/'data/demographics';target.mkdir(exist_ok=True)
    out.to_parquet(target/'annual_demographics.parquet',index=False,compression='zstd')
    out.to_csv(target/'annual_demographics.csv',index=False)
    out.groupby('school_year')[['enrollment_record_available','frpm_record_available','enrollment_value_available','frpm_value_available']].sum().to_csv(target/'join_coverage.csv')
    (target/'source_manifest.json').write_text(json.dumps(manifest,indent=2))
    print('Saved',len(out),'annual demographic rows',flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--cache',type=Path,default=ROOT.parent/'heat-cache/cde')
    main(p.parse_args().cache)

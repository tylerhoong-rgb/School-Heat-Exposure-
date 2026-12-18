import io
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from datetime import date
import duckdb
import numpy as np
import pandas as pd
import pytest
from backfill import daymet_dates,parse_prism,START,END
from demographics import old_enrollment,new_enrollment
from historical_database import compute_metrics,period_counts


def test_daymet_keeps_feb29_and_does_not_shift_after_leap_day():
    f=pd.DataFrame({'year':[2020,2020,2020,2020,2021], 'yday':[59,60,61,365,1]})
    assert daymet_dates(f).dt.strftime('%Y-%m-%d').tolist()==['2020-02-28','2020-02-29','2020-03-01','2020-12-30','2021-01-01']


def test_prism_detects_incomplete_batch():
    raw=b'PRISM Time Series Data\nName,Longitude,Latitude,Date,tmin (degrees C),tmax (degrees C)\np1,0,0,2020-01-01,10,20\n'
    with pytest.raises(ValueError,match='incomplete'):
        parse_prism(raw,['p1'],'2020-01-01','2020-01-02')


def test_prism_keeps_dates_after_historical_period():
    raw = (b'Grid Cell Interpolation: Off\n'
           b'Name,Longitude,Latitude,Date,tmin (degrees C),tmax (degrees C)\n'
           b'p1,0,0,2026-12-16,10,20\n')
    result = parse_prism(raw, ['p1'], '2026-12-16', '2026-12-16')
    assert result.date.tolist() == [pd.Timestamp('2026-12-16')]
    assert result.tmax_c.tolist() == [20]


def test_old_enrollment_uses_combined_without_primary_double_count(tmp_path):
    p=tmp_path/'old.txt'
    p.write_text('ACADEMIC_YEAR\tCDS_CODE\tENR_TYPE\tRACE_ETHNICITY\tGENDER\tENR_TOTAL\n'
                 '2014-15\t01123451234567\tC\t5\tF\t12\n'
                 '2014-15\t01123451234567\tC\t5\tM\t13\n'
                 '2014-15\t01123451234567\tP\t5\tF\t100\n')
    f=old_enrollment(p,{'01123451234567'})
    assert len(f)==1
    assert f.enrollment_total.iloc[0]==25
    assert f.race_hispanic_latino.iloc[0]==25


def test_new_enrollment_filters_aggregate_totals_and_retains_suppression(tmp_path):
    p=tmp_path/'new.txt'
    p.write_text('AcademicYear\tAggregateLevel\tCountyCode\tDistrictCode\tSchoolCode\tReportingCategory\tTOTAL_ENR\n'
                 '2024-25\tS\t01\t12345\t1234567\tTA\t40\n'
                 '2024-25\tS\t01\t12345\t1234567\tRE_H\t*\n'
                 '2024-25\tS\t01\t12345\t1234567\tGN_F\t20\n'
                 '2024-25\tT\t00\t\t\tTA\t5000\n')
    f=new_enrollment(p,{'01123451234567'})
    assert len(f)==1 and f.enrollment_total.iloc[0]==40
    assert pd.isna(f.race_hispanic_latino.iloc[0])


def test_heat_metrics_do_not_bridge_missing_calendar_day_or_fake_zero():
    db=duckdb.connect()
    daily=pd.DataFrame({'source':['test']*5,'cell_id':['a']*4+['b'],
      'date':pd.to_datetime(['2020-12-28','2020-12-29','2020-12-30','2021-01-01','2020-12-28']),
      'tmin_c':[20.,20.,20.,20.,np.nan],'tmax_c':[35.,35.,35.,35.,np.nan]})
    db.register('daily',daily);db.execute('CREATE VIEW grid_daily AS SELECT * FROM daily')
    f=compute_metrics(db,'2020-12-28','2021-01-01',[95.])
    a=f[f.cell_id=='a'].iloc[0];b=f[f.cell_id=='b'].iloc[0]
    assert a.hot_days_observed==4
    assert a.longest_hot_run_days==3
    assert a.hot_spell_events_observed==1
    assert a.hot_spell_days_observed==3
    assert pd.isna(b.hot_days_observed)


def test_source_calendar_expected_days():
    gregorian,source,omitted=period_counts(2020,'Daymet-V4R1')
    assert omitted==1 and gregorian-source==1
    assert period_counts(2019,'Daymet-V4R1')[2]==0
    assert period_counts(2020,'PRISM-4km-bulk')[2]==0

import csv
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import numpy as np
import rasterio
from rasterio.transform import from_origin
from pipeline import connect, extract, summarize, days, metrics, load_schools


def school_db(tmp_path):
    db=connect(tmp_path/'test.sqlite')
    db.execute("INSERT INTO schools VALUES ('00123456789012','Test','County','District',34,-118,'60','Active','valid','fixture')")
    db.execute("INSERT INTO schools VALUES ('00123456789013','Missing','County','District',NULL,NULL,'60','Active','missing','fixture')")
    db.commit()
    return db


def raster(tmp_path, values, units='C'):
    p=tmp_path/'test.tif'
    with rasterio.open(p,'w',driver='GTiff',width=2,height=2,count=1,dtype='float32',
                       crs='EPSG:4326',transform=from_origin(-119,35,1,1),nodata=-9999) as ds:
        ds.write(np.array(values,dtype='float32'),1)
    return p


def test_raster_cell_units_missing_and_revisions(tmp_path):
    db=school_db(tmp_path)
    p=raster(tmp_path,[[0,0],[0,95]])
    assert extract(db,p,'test','tmax','2024-09-01',units='F')==2
    row=db.execute("SELECT * FROM daily_temperature WHERE school_id='00123456789012'").fetchone()
    assert abs(row['tmax_c']-35)<1e-6
    assert db.execute("SELECT quality FROM observations WHERE school_id='00123456789013'").fetchone()[0]=='invalid_coordinates'
    assert extract(db,p,'test','tmax','2024-09-01',units='F')==0
    raster(tmp_path,[[0,0],[0,-9999]])
    extract(db,p,'test','tmax','2024-09-01',units='F')
    assert db.execute("SELECT tmax_c FROM daily_temperature WHERE school_id='00123456789012'").fetchone()[0] is None
    assert db.execute('SELECT COUNT(*) FROM assets').fetchone()[0]==2


def test_missing_day_breaks_hot_spell_and_threshold_inclusive():
    c=list(days('2024-09-01','2024-09-07'))
    records={d.isoformat():dict(tmax_c=35,tmin_c=20) for i,d in enumerate(c) if i!=3}
    m=summarize(records,c,95,3)
    assert m['hot_days_observed']==6
    assert m['hot_spell_events_observed']==2
    assert m['hot_spell_days_observed']==6
    assert m['longest_hot_run_days']==3
    assert m['complete_period']==0
    assert m['mean_midpoint_temperature_c']==27.5


def test_all_missing_is_not_zero_and_inverted_pair():
    c=list(days('2024-01-01','2024-01-02'))
    m=summarize({'2024-01-01':dict(tmax_c=30,tmin_c=40)},c,90,3)
    assert m['hot_days_observed'] is None
    assert m['valid_pair_days']==0
    assert m['coverage_fraction']==0


def test_leap_day_counts_and_warm_run_at_period_end():
    c=list(days('2024-02-28','2024-03-01'))
    assert len(c)==3
    m=summarize({d.isoformat():dict(tmax_c=40,tmin_c=None) for d in c},c,100,3)
    assert m['hot_spell_events_observed']==1
    assert m['complete_period']==1
    assert m['mean_midpoint_temperature_c'] is None


def test_metrics_includes_schools_without_coordinates(tmp_path):
    db=school_db(tmp_path)
    extract(db,raster(tmp_path,[[0,0],[0,35]]),'test','tmax','2024-09-01')
    output=tmp_path/'metrics.csv'
    metrics(db,'2024-09-01','2024-09-02',output)
    rows=list(csv.DictReader(output.open()))
    assert len(rows)==6
    assert rows[-1]['hot_days_observed']==''
    assert rows[0]['expected_days']=='2'


def test_cde_filters_and_retains_missing_coordinates(tmp_path):
    p=tmp_path/'schools.txt'
    p.write_text('CDSCode\tSchool\tStatusType\tSOC\tLatitude\tLongitude\n'
                 '00123456789012\tActive\tActive\t60\t34\t-118\n'
                 '00123456789013\tMissing\tActive\t61\tNo Data\tNo Data\n'
                 '00123456789014\tClosed\tClosed\t60\t34\t-118\n'
                 '00123456789015\tHigh\tActive\t66\t34\t-118\n')
    db=connect(tmp_path/'test.sqlite')
    assert load_schools(db,p)==2
    assert db.execute("SELECT coordinate_status FROM schools WHERE name='Missing'").fetchone()[0]=='missing_or_outside_CA_bounds'

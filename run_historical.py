"""Collect missing historical data, rebuild metrics, and validate the complete dataset."""
import subprocess
import sys
from pathlib import Path
from backfill import ROOT


def run(script,*args):
    subprocess.run([sys.executable,str(ROOT/script),*args],cwd=ROOT,check=True)


def main():
    # The checked-in mapping preserves the original school/raster geometry.
    if not (ROOT/'data/school_cells.csv').exists():
        raise SystemExit('School-cell mapping missing; run backfill.py map --raster <reference PRISM raster> first.')
    run('demographics.py')
    run('backfill.py','prism')
    run('backfill.py','daymet')
    run('backfill.py','export')
    run('historical_database.py','--build-metrics','--compare-sources')
    run('validate_historical.py')

if __name__=='__main__':main()

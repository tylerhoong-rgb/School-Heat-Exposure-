"""Project school heat exposure by adding LOCA2 monthly changes to daily PRISM."""
import argparse
from pathlib import Path

import numpy as np
import pandas as pd

from historical_database import ROOT, SOURCES, open_database

OUTPUT = ROOT / 'data/projections'
THRESHOLD_F = np.array([90, 95, 100])
THRESHOLD_C = (THRESHOLD_F - 32) * 5 / 9
MONTHS = [8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6]
MONTH_WEIGHTS = [31, 30, 31, 30, 31, 31, 28.25, 31, 30, 31, 30]


def observed_years():
    with open_database(include_recent=False) as db:
        schools = db.execute('''SELECT m.school_id, m.cell_id, s.county FROM school_cells m
                             JOIN schools s USING(school_id) WHERE m.source=? ORDER BY m.school_id''',
                             [SOURCES[0]]).df()
        years = {}
        for year in range(2015, 2025):
            start = f'{year}-08-01'
            end = f'{year + 1}-06-30'
            daily = db.execute('''SELECT date,cell_id,tmax_c FROM grid_daily
                                 WHERE source=? AND date BETWEEN ? AND ?''',
                               [SOURCES[0], start, end]).df()
            matrix = daily.pivot(index='cell_id', columns='date', values='tmax_c')
            calendar = pd.date_range(start, end)
            values = matrix.reindex(index=schools.cell_id, columns=calendar).to_numpy()
            if not np.isfinite(values).all():
                raise ValueError(f'Missing PRISM Tmax in {year}–{year + 1}')
            years[year] = (values, calendar.month.to_numpy())
    return schools, years


def replay(years, school_years, delta):
    """Return school-level averages across complete August–June analog years."""
    all_means, all_counts, all_runs = [], [], []
    for year in school_years:
        days, months = years[year]
        shifted = days + delta[:, months - 1]
        all_means.append(shifted.mean(axis=1))
        hot = shifted[:, :, None] >= THRESHOLD_C
        all_counts.append(hot.sum(axis=1))
        streak = np.zeros((len(days), len(THRESHOLD_F)), dtype=int)
        longest = np.zeros_like(streak)
        for hot_day in hot.transpose(1, 0, 2):
            streak = np.where(hot_day, streak + 1, 0)
            longest = np.maximum(longest, streak)
        all_runs.append(longest)
    return tuple(np.mean(values, axis=0) for values in (all_means, all_counts, all_runs))


def run(output=OUTPUT):
    drivers = pd.read_parquet(output / 'loca2_monthly_tmax.parquet')
    schools, years = observed_years()
    zero = np.zeros((len(schools), 12))
    reference = replay(years, range(2015, 2025), zero)
    calibration = replay(years, range(2015, 2021), zero)
    holdout = replay(years, range(2021, 2025), zero)
    model_rows, benchmark_rows, holdout_rows = [], [], []
    for (model, scenario), run_data in drivers.groupby(['model', 'scenario'], sort=True):
        def monthly(period):
            frame = run_data.loc[run_data.period.eq(period)]
            values = frame.pivot(index='school_id', columns='month', values='tmax_c')
            values = values.reindex(index=schools.school_id, columns=MONTHS)
            if not np.isfinite(values.to_numpy()).all():
                raise ValueError(f'Missing LOCA2 {period} monthly input for {model}/{scenario}')
            return values.to_numpy()

        baseline = monthly('reference')
        future = monthly('future')
        delta = zero.copy()
        delta[:, np.array(MONTHS) - 1] = future - baseline
        projected = replay(years, range(2015, 2025), delta)
        metadata = schools[['school_id', 'county']].assign(model=model, scenario=scenario)
        for index, threshold in enumerate(THRESHOLD_F):
            model_rows.append(metadata.assign(
                threshold_f=int(threshold),
                baseline_mean_tmax_c=reference[0], projected_mean_tmax_c=projected[0],
                baseline_hot_days=reference[1][:, index], projected_hot_days=projected[1][:, index],
                projected_longest_hot_run_days=projected[2][:, index],
            ))

        external_base = np.average(baseline, axis=1, weights=MONTH_WEIGHTS)
        external_future = np.average(future, axis=1, weights=MONTH_WEIGHTS)
        benchmark_rows.append(metadata.assign(
            loca2_reference_mean_tmax_c=external_base,
            loca2_future_mean_tmax_c=external_future,
            loca2_change_c=external_future - external_base,
            custom_reference_mean_tmax_c=reference[0],
            custom_future_mean_tmax_c=projected[0],
            custom_change_c=projected[0] - reference[0],
        ))

        hindcast_delta = zero.copy()
        hindcast_delta[:, np.array(MONTHS) - 1] = monthly('holdout') - monthly('calibration')
        estimated = replay(years, range(2015, 2021), hindcast_delta)
        for index, threshold in enumerate(THRESHOLD_F):
            holdout_rows.append({
                'model': model, 'scenario': scenario, 'threshold_f': int(threshold),
                'schools': len(schools),
                'custom_hot_days_mae': np.mean(abs(estimated[1][:, index] - holdout[1][:, index])),
                'persistence_hot_days_mae': np.mean(abs(calibration[1][:, index] - holdout[1][:, index])),
                'custom_tmax_mae_c': np.mean(abs(estimated[0] - holdout[0])),
                'persistence_tmax_mae_c': np.mean(abs(calibration[0] - holdout[0])),
            })

    by_model = pd.concat(model_rows, ignore_index=True)
    by_model['change_hot_days'] = by_model.projected_hot_days - by_model.baseline_hot_days
    by_model['reference_period'] = '2015–16 to 2024–25'
    by_model['future_period'] = '2035–36 to 2054–55'
    summary = by_model.groupby(['school_id', 'county', 'scenario', 'threshold_f'], as_index=False).agg(
        reference_period=('reference_period', 'first'),
        future_period=('future_period', 'first'),
        model_count=('model', 'nunique'),
        baseline_hot_days=('baseline_hot_days', 'first'),
        projected_hot_days_median=('projected_hot_days', 'median'),
        projected_hot_days_min=('projected_hot_days', 'min'),
        projected_hot_days_max=('projected_hot_days', 'max'),
        change_hot_days_median=('change_hot_days', 'median'),
        projected_mean_tmax_c_median=('projected_mean_tmax_c', 'median'),
        projected_longest_hot_run_days_median=('projected_longest_hot_run_days', 'median'),
    )
    benchmark = pd.concat(benchmark_rows, ignore_index=True)
    if (
        by_model.duplicated(['school_id', 'scenario', 'model', 'threshold_f']).any()
        or not by_model.projected_hot_days.between(0, 335).all()
        or not by_model.projected_longest_hot_run_days.le(by_model.projected_hot_days).all()
        or not summary.model_count.eq(3).all()
        or len(summary) != len(schools) * 2 * len(THRESHOLD_F)
    ):
        raise ValueError('Projection outputs failed cardinality or heat-metric checks')
    by_model.to_parquet(output / 'heat_projections_by_model.parquet', index=False, compression='zstd')
    summary.to_parquet(output / 'school_heat_projections.parquet', index=False, compression='zstd')
    benchmark.to_parquet(output / 'loca2_temperature_comparison.parquet', index=False, compression='zstd')
    pd.DataFrame(holdout_rows).to_csv(output / 'hindcast_validation.csv', index=False, float_format='%.4f')
    benchmark.groupby(['model', 'scenario']).mean(numeric_only=True).to_csv(
        output / 'statewide_temperature_comparison.csv', float_format='%.4f')
    print(f'Wrote {len(summary):,} school projections and {len(by_model):,} model-level records.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, default=OUTPUT)
    run(parser.parse_args().data)

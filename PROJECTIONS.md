# Future school heat projections

This collection estimates outdoor daytime heat at 5,842 current California public elementary school locations. The reference period is school years 2015–16 through 2024–25. The future window is 2035–36 through 2054–55 under SSP2-4.5 and SSP3-7.0. A school year here runs August through June and includes weekends and holidays.

## Custom model

The model takes daily maximum temperatures from PRISM at each school location and uses them as ten observed weather sequences. For each school, calendar month, scenario and climate model, it computes the difference between the future and reference monthly mean daily maximum temperatures from Cal-Adapt LOCA2-Hybrid. It adds that change to each observed day in the matching month, then recalculates school-year hot days at or above 90°F, 95°F and 100°F, the longest hot spell and mean daily maximum temperature. It averages the ten shifted school-year sequences per model. The dashboard summary gives the median and minimum/maximum of the three model estimates.

This approach preserves PRISM's local baseline and much of its day-to-day variation. Warming changes month by month. The method reuses historical weather sequencing and within-month variability, so it can miss future changes in temperature extremes and heatwave persistence. The input contains a single realization, r1i1p1f1, for ACCESS-CM2, EC-Earth3 and MPI-ESM1-2-HR under each scenario. The range describes those three models only. Scenario ordering can vary between individual model runs in this time window. The projections describe expected conditions over a period and should be displayed with their time window and scenario.

LOCA2-Hybrid monthly Tmax comes from the 3 km California grid. The extractor chooses the closest grid point with a complete monthly series within 10 km. The greatest distance used was 3.86 km. Source URLs and selected grid coordinates are in the extracted input table. The reference and future periods use the same scenario/member run, which begins in 2015. The export covers maximum air temperature and measures derived from it. The dashboard should label these measures as outdoor air temperatures.

## Comparison with existing projections

| Dataset | Characteristics | Role |
|---|---|---|
| Cal-Adapt LOCA2-Hybrid | Daily native scale, about 3 km over California, statistically downscaled CMIP6. Cal-Adapt provides SSP2-4.5, SSP3-7.0 and SSP5-8.5. | Source of the monthly changes used here. The project also exports the direct LOCA2 monthly Tmax averages and changes for the same school points and model runs. Direct daily LOCA2 is the next benchmark for hot-day counts and spell lengths. |
| Cal-Adapt UCLA WRF | Physically based dynamical downscaling, including hourly runs at about 3 km in California, with SSP3-7.0 the main 3 km scenario. | Useful for checking how modeled heat persistence and time of day differ under a shared scenario. |
| NASA NEX-GDDP-CMIP6 | Daily global downscaled CMIP6 at 0.25° (roughly 25 km). | A regional warming cross-check. Its grid is coarse for comparing individual California campuses. |

Sources: [Cal-Adapt climate model documentation](https://analytics.cal-adapt.org/data-tools/data-documentation/climate-model-sims.html), [Cal-Adapt data catalog](https://analytics.cal-adapt.org/data/more_data/), [Scripps LOCA2-Hybrid description](https://loca.ucsd.edu/loca-version-2-for-california-ca-may-2023/), [NASA NCCS NEX-GDDP-CMIP6 documentation](https://www.nccs.nasa.gov/data-collections/nex-gddp-cmip6/). Inputs are from Cal-Adapt Analytics Engine and Scripps Institution of Oceanography. Local daily observations are PRISM from Oregon State University.

The direct LOCA2 runs show **0.42°C to 1.24°C** more mean daily Tmax in the future period across the six model–scenario combinations, averaged equally across school locations. Monthly averages are weighted by standard Gregorian month lengths for the August–June window. The custom model produces almost the same changes because it inherits those warming inputs. The numerical table compares each model's temperature levels before and after applying the change to PRISM. This comparison checks how the PRISM baseline changes projected temperature levels. The direct LOCA2 comparison uses monthly means, so it does not measure agreement in daily hot-day counts. WRF and NASA were reviewed for comparison design.

## Held-out evaluation

The hindcast uses PRISM school years 2015–16 through 2020–21 as weather sequences, adds the change estimated by each LOCA2 run for 2021–22 through 2024–25, and evaluates against PRISM for those four later years. The comparison uses mean absolute error across schools for each school's average annual metric. The persistence baseline uses the original six school years with zero warming adjustment.

At 95°F, the custom runs had **2.86–6.78 days of mean absolute error**, compared with **2.85 days** for persistence. Across 18 model, scenario and threshold combinations, only one improved on persistence. The short holdout tests regional climatology changes and is not a test of predicting individual weather days. For dashboard display, use a “Planning projection” label, show the model range, and retain historical heat separately. Before using the projections for decisions sensitive to threshold exceedances, compare directly with daily LOCA2 outputs and a wider set of climate models.

## Dashboard data

| Table | Grain and fields |
|---|---|
| `school_heat_projections` | School × scenario × threshold. Baseline, projected median hot days, model minimum/maximum, median change and estimated heat-spell length. |
| `heat_projections_by_model` | School × scenario × climate model × threshold. Values for each of the three models. |
| `loca2_temperature_comparison` | School × scenario × climate model. Direct LOCA2 and custom reference and future mean daily Tmax in °C. |
| `hindcast_validation.csv` | Model × scenario × threshold. Held-out errors for the custom model and persistence. |
| `statewide_temperature_comparison.csv` | Model × scenario. Mean comparison across school locations, weighting every school equally. |

Join on the 14-character CDS code stored as `school_id`. Use `future_period` and `reference_period` for labels. The spread columns summarize the three model means, so a map or chart legend should say “range across three models.” Projected hot days can be fractional because each value averages school years.

```powershell
python historical_database.py --sql "SELECT school_id, projected_hot_days_median, projected_hot_days_min, projected_hot_days_max FROM school_heat_projections WHERE scenario='ssp245' AND threshold_f=95" --output projected_95F.csv
```

To recalculate using the included LOCA2 inputs:

```powershell
python -m pip install -r requirements.txt
python project_heat.py
```

To retrieve those inputs again from the public Cal-Adapt archives, install `requirements-projections.txt` in the same environment, run `python loca2_monthly.py`, and then rerun `python project_heat.py`. The processed input and output Parquet files are included. Recalculation from those files needs no climate-data downloads.

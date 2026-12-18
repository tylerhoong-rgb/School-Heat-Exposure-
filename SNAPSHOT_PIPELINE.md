> This document covers the original `pipeline.py` and ten-date SQLite workflow. The full historical database and Daymet collection use the new modules described in the main README.

# California School Heat Data

A local Python + SQLite pipeline for collecting daily PRISM temperature rasters, sampling every active California public elementary school, and exporting heat metrics. This is the data phase of the school heat exposure project. No server or dashboard is needed.

## Included data and scope

The recommended main period is school years 2014–15 through 2024–25; see `TIME_RANGE.md` for the cross-source assessment.

See `data/BUILD_REPORT.md` for the actual dates and record counts included in this delivery. A short verification snapshot is not a completed historical backfill.

The school population is the current CDE public-school directory, filtered to `StatusType=Active` and `SOC` 60 or 61. Charter schools remain included. CDE classifies K–12 combination schools separately (SOC 65); they are outside this elementary-school definition. Schools with absent or invalid coordinates remain in the database with explicit missing observations. CDS codes are TEXT to preserve leading zeros.

Historical temperatures describe exposure at **today's listed school coordinates**. This is not a reconstruction of historical school openings, closures, relocations, or enrollment. Virtual schools are not removed by this filter; a listed administrative address may not represent student exposure.

## Setup on Windows

Extract the ZIP, open this folder in VS Code, and open its terminal. Python 3.11 or newer is recommended.

```powershell
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

All commands below run in the extracted folder. On macOS/Linux use `python3` for setup and `.venv/bin/python` afterward.

## Use the supplied database

Open `data/heat.sqlite` with a SQLite viewer, or open the exported metrics CSV in Excel. Run an explicit period summary with:

```powershell
.venv\Scripts\python pipeline.py metrics --start 2024-09-01 --end 2024-09-07 --output data/historical_metrics.csv
```

## Collect more temperature dates

This example downloads one additional week, extracting both minimum and maximum temperature for all schools. Each national raster is downloaded once for all schools, and duplicate school pixels are sampled once. Downloads are cached. The default resolution is 4 km; `--resolution 800m` creates a separate source series.

```powershell
.venv\Scripts\python pipeline.py prism --start 2024-09-08 --end 2024-09-14
.venv\Scripts\python pipeline.py metrics --start 2024-09-01 --end 2024-09-14 --output data/september_partial.csv
```

Choose a historical year range before running a large backfill. Long periods download two CONUS rasters per day and can consume many GB. The routine is sequential. Repeating a command uses cached rasters and skips hashes already imported. A failed raster does not cancel successful imports; the command exits with an error and records failures in `data/failures.json`. Resolve those failures before calling a period complete.

For recent dates, rerun the desired date window with `--refresh` when updated provider data are needed. PRISM revises recent grids over approximately six months. Avoid refreshing the same file more than twice in 24 hours, in accordance with PRISM download limits. This code does not automatically schedule updates or check the provider's release-date API. The database retains previous imported revisions and exposes the most recently imported revision in its views.

## Rebuild from an empty database

The CDE snapshot file is included so a rebuild uses the same geography.

```powershell
.venv\Scripts\python pipeline.py --db data/rebuilt.sqlite schools --file data/raw/pubschls.txt
.venv\Scripts\python pipeline.py --db data/rebuilt.sqlite prism --start 2024-09-01 --end 2024-09-07
```

A changed CDE snapshot requires a new database, preserving the relationship between temperatures and school locations. To collect a fresh directory, use a new database and `schools --refresh`.

## How raster temperature becomes a school record

1. Read daily PRISM Tmin and Tmax grids with Rasterio/GDAL.
2. Transform each school longitude/latitude (WGS84) into the raster coordinate reference system.
3. Select the raster cell containing the point. This is point sampling, not a campus-area average or interpolation.
4. Apply raster scale/offset metadata, then convert declared units into Celsius.
5. Mark missing pixels, invalid coordinates, locations outside the raster, and implausible temperatures as missing with a reason. The broad QC range is −90°C to 65°C.
6. Save observations with the source, date, raw-file SHA-256, retrieval time, raster CRS, grid resolution, and cell row/column. Raw provider archives contain further model/version information.
7. Calculate metrics over every calendar date in the requested inclusive period. Missing days interrupt consecutive-day runs.

## Metrics

Each CSV row represents a school, source, explicit date window, and temperature threshold. Thresholds are exploratory and configurable, not clinical or official school closure criteria.

| Field | Definition |
|---|---|
| `expected_days` | Number of calendar days in the inclusive requested period |
| `valid_tmax_days` | Days with a usable daily maximum |
| `valid_pair_days` | Days with usable Tmin and Tmax |
| `coverage_fraction` | Valid Tmax days / expected days |
| `hot_days_observed` | Days with Tmax greater than or equal to the threshold |
| `hot_day_fraction` | Observed hot days / valid Tmax days |
| `mean_tmax_c` | Arithmetic mean of valid daily maxima |
| `mean_midpoint_temperature_c` | Mean of (Tmin + Tmax) / 2 on valid paired days; an estimate, not an hourly mean |
| `peak_tmax_c` | Highest valid daily maximum |
| `longest_hot_run_days` | Longest consecutive run meeting the threshold |
| `hot_spell_events_observed` | Number of runs of at least the minimum length (default 3 days) |
| `hot_spell_days_observed` | Total days in those qualifying runs |
| `complete_period` | 1 only when every requested day has valid Tmax |

If a supplied Tmin exceeds Tmax, both are excluded from summaries for that date; raw observations remain available for review. No-data periods produce blank heat counts, not false zeros. Observed counts are not scaled up to fill missing dates. Spell counts can be truncated at the requested boundaries or by missing days; an incomplete period cannot establish a complete-period event count.

Default thresholds are 90°F (32.222…°C), 95°F (35°C), and 100°F (37.777…°C). Override them with `--thresholds 85 90 95`; change spell length with `--run-length 4`.

A school-year calendar window can be requested explicitly, for example August 1 through June 30. This includes weekends and holidays. Actual attendance-day exposure requires school-specific instructional calendars, which are not included. Multi-year changes and baseline anomalies should be calculated only after comparable complete historical periods have been collected. Air temperature rasters do not measure classroom, pavement, shade, humidity-adjusted heat index, or WBGT.

## SQLite tables and views

| Object | Contents |
|---|---|
| `schools` | School identifiers, names, district/county, coordinates, coordinate QC, directory hash |
| `assets` | One record per imported daily raster revision, source, variable, provenance |
| `observations` | School/cell temperatures and quality reasons for each asset |
| `latest_observations` | Most recently imported asset revision for each school/source/variable/date |
| `daily_temperature` | Daily paired Tmax/Tmin values by school and source |

Example queries:

```sql
SELECT school_id, name, county FROM schools ORDER BY county, name;
SELECT * FROM daily_temperature WHERE school_id = 'YOUR_14_DIGIT_CDS_CODE' ORDER BY source, date;
SELECT source, MIN(date), MAX(date), COUNT(*) FROM assets GROUP BY source;
SELECT quality, COUNT(*) FROM observations GROUP BY quality;
```

The underlying SQLite schema is intentionally small. Metrics are reproducible CSV exports rather than a mutable table whose threshold/date definitions could become ambiguous. Close SQLite viewers before copying or replacing a live database.

## Other rasters and Daymet

A generic importer accepts a georeferenced single-band daily GeoTIFF or BIL (or a ZIP containing exactly one). Specify its units and a unique source identifier:

```powershell
.venv\Scripts\python pipeline.py raster --file path/to/daily_tmax.tif --source custom-grid-v1 --variable tmax --date 2024-09-01 --units C --url https://provider.example/data
```

PRISM automatic collection is implemented and validated in this version. Automatic Daymet NetCDF ingestion is not implemented. Do not pass an annual multiband/NetCDF file to the daily importer. Daymet can be added through a dedicated adapter; it must retain its own source/version and calendar. Daymet includes February 29 but omits December 31 in leap years. Never combine or average PRISM and Daymet records silently.

## Tests

```powershell
.venv\Scripts\python -m pip install pytest
.venv\Scripts\python -m pytest -q
```

Tests use tiny synthetic rasters to verify cell selection, unit conversion, nodata, revisions, school filters, missing coverage, threshold equality, leap days, and hot-spell boundaries. Real-data checks and actual snapshot coverage are recorded in `data/BUILD_REPORT.md`.

## Sources

- CDE directory downloads: https://www.cde.ca.gov/ds/si/ds/pubschls.asp
- CDE fields and school codes: https://www.cde.ca.gov/ds/si/ds/fspubschls.asp
- PRISM data: https://prism.oregonstate.edu/data/
- PRISM current download service and limits: https://prism.oregonstate.edu/documents/PRISM_downloads_web_service.pdf
- PRISM update calendar: https://prism.oregonstate.edu/calendar/
- PRISM terms and required acknowledgments: https://prism.oregonstate.edu/terms/
- Daymet calendar and spatial definitions: https://daymet.ornl.gov/overview

When publishing results, acknowledge the providers under their current terms and include retrieval dates, raster resolution, school selection, threshold definitions, and completeness. The original PRISM raster archives remain downloadable from their recorded URLs.

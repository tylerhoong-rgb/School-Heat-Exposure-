# Historical database methods

The study covers the fixed cohort of 5,842 current active California public elementary schools in the original CDE directory snapshot. School codes 60/61 are included, including charter schools; K–12 combination schools are a separate CDE category and are outside this cohort. Historical temperatures describe current site coordinates, not reconstructed historical school populations. Schools may not have existed throughout the historical period. Virtual schools' administrative addresses may not represent student exposure.

## Period and temperature sources

Collect continuous daily values from August 1, 2014 through June 30, 2025. Annual summaries use eleven August–June calendar windows, 2014–15 through 2024–25. July records between these windows remain in the daily database. Windows include weekends, holidays and pandemic closures; they are not measured attendance-day exposure.

- **PRISM-4km-bulk:** official PRISM Data Explorer bulk point extraction, daily Tmin/Tmax, SI units, 4 km, interpolation off. The 5,842 school locations occupy 2,092 distinct raster cells. The service is called with at most 500 locations and at most one calendar year per job. The response provides values rounded to 0.1°C. This differs from the full precision rasters used in the original ten-date snapshot. The historical series keeps a separate source identifier; thresholds near a rounding boundary can change classification. The service's provider-operated raster extraction replaces downloading thousands of full national grids.
- **Daymet-V4R1:** official Daymet Single Pixel API, daily Tmin/Tmax at each distinct school coordinate. There are 5,817 distinct requested coordinates; schools sharing exactly the same coordinates reuse that response. The extraction selects the underlying 1 km raster pixel. Neighboring coordinates are not merged based on an assumed grid alignment. API output is reported to 0.01°C. The API header distinguishes software version from the cited V4 R1 dataset.

Both are modeled outdoor air temperatures, not station measurements at each school. Differences between products reflect resolution, interpolation/modeling and day definitions as well as estimation uncertainty. The comparison is a product comparison, not independent ground-truth validation. PRISM days are 24-hour periods ending at 1200 UTC on the labeled date. Equal date labels do not establish identical measurement windows across products.

## Calendars and quality

Daymet keeps February 29 and drops December 31 in leap years. The pipeline decodes day-of-year as January 1 plus (yday−1); it does not use a no-leap calendar. The source-native metrics report expected Gregorian days, expected source days, and structural source-calendar omissions. Completeness uses expected source dates and is not a claim that Daymet supplies every Gregorian day.

Cross-source metrics use shared calendar dates: December 31 in leap years is excluded from both sources. Values failing QC remain missing; common-date comparison does not impute them. Both valid-day counts are supplied so comparisons with incomplete individual coverage can be excluded. Consecutive spells break across any missing Gregorian day, including Daymet's omitted December 31; runs are not joined across the gap.

The broad temperature QC interval is −90°C to 65°C. Nonnumeric values, provider fill values outside this interval and inverted Tmin/Tmax pairs are excluded from metrics. Missing days are not filled with zero. Raw provider responses remain in the local cache; the checked-in provenance contains URLs, parameters, response SHA-256 and UTC retrieval timestamps. The original raw-response cache is deliberately excluded from Git; it can be reconstructed by the collectors. Provider values and releases may change on a later rerun.

## Demographic harmonization

`annual_demographics` has one row per current school per school year. It joins annual Census Day enrollment, race/ethnicity and gender counts with official FRPM counts and eligibility fractions using 14-character CDS codes and matching academic years.

- For 2014–15 through 2022–23, use CDE's consolidated historical school enrollment files and **ENR_TYPE=C**, combined primary and short-term enrollment. Do not add primary-only records, which would double count students. Sum mutually exclusive race/gender records to obtain school totals. The historical total excludes adults enrolled in K–12 programs.
- For 2023–24 and 2024–25, use the new Census Day files. Filter **AggregateLevel=S** and **ReportingCategory=TA** for totals, and read separate RE_* and GN_* categories for race/ethnicity and gender. County, district and statewide aggregates are excluded. School-level Y/N charter flags describe each school; there is no extra ALL school-level total to add.
- TK is included within kindergarten in the old structure and appears as a separate grade starting in 2023–24. New TK/K–12 totals also include adults enrolled in these grades. `enrollment_definition` preserves this measurement change; enrollment trends require interpretation rather than treating the definitions as identical.
- Use official FRPM school-level annual files, not the LCFF Unduplicated Pupil Count poverty measure. The denominator from each FRPM file is retained separately from Census Day enrollment. Compute `frpm_fraction` as FRPM count / that FRPM denominator; preserve the reported fraction as a separate field.
- Suppressed symbols, blank fields, absent categories and unmatched records remain null. Missing race categories are not inferred to be zero, and suppressed counts are not recovered from totals. Row availability and usable-value availability are reported separately.
- Do not use a current school's characteristics as its historical demographics. All annual values come from the matching year. An unmatched historical record is explicitly flagged and can reflect later opening, reorganizations or other identifier/reporting differences; it does not establish a specific cause.

Race columns use the provider's categories: Hispanic/Latino, Asian, Black/African American, Filipino, White, American Indian/Alaska Native, Pacific Islander, two or more races, and not reported. Fractions use the matching enrollment total, remain null for missing/zero denominators, and are not inferred for suppressed records.

## Metrics and data layout

The historical physical database consists of compressed Parquet tables plus the school-to-source-location mapping. `historical_database.open_database()` creates portable DuckDB SQL views. It avoids a giant duplicated school-by-date SQLite table. Each source/year partition remains a separate file. The original `data/heat.sqlite` remains the ten-date verification snapshot; it is not the historical database.

| File/object | Meaning |
|---|---|
| `data/historical/<source>/<year>.parquet` | Unique extraction-location/day Tmin and Tmax, in Celsius |
| `data/school_cells.csv` | School-to-source-location foreign keys; PRISM cells and Daymet requested-coordinate IDs |
| `data/demographics/annual_demographics.parquet` | One row per school/year with harmonized annual demographic values |
| `data/demographics/join_coverage.csv` | Annual matched records and usable-value counts |
| `data/annual_heat_metrics.parquet` | School/source/year/threshold metrics with source-native calendar coverage |
| `data/school_heat_profiles.parquet` | Heat metrics joined to matching annual demographics |
| `data/source_comparison.parquet` | PRISM–Daymet differences calculated on shared calendar dates |
| `data/annual_heat_summary.csv` | Small statewide mean/count summary; school-weighted, not student-weighted |
| `data/*_provenance.json` | Temperature provider response hashes and retrieval information |
| `data/demographics/source_manifest.json` | CDE source URLs, file hashes and cached-file timestamps |
| `data/historical_validation.json` | Actual final counts, validations and Parquet checksums |

Metrics include observed days at or above 90°F, 95°F and 100°F; mean daily Tmax/Tmin; mean (Tmin+Tmax)/2; peak Tmax; longest hot run; and number/duration of runs lasting at least three days. Thresholds are exploratory definitions, not clinical thresholds or school closure criteria. Mean midpoint temperature is an estimate, not an hourly mean. Absolute counts on incomplete periods must not be compared as complete-year counts.

## Reproduce

Install `requirements.txt`, then run from the repository folder:

```powershell
python run_historical.py
```

Collectors resume from a sibling `heat-cache/` folder. PRISM job tickets are persisted so interrupted work resumes its original provider job. Default collection is sequential for PRISM and four requests at a time for Daymet; optional worker counts are available on `backfill.py`. Retry delays and rate-limit responses are respected. CDE downloads include substantial historical files; allow enough disk space and time. Existing checked-in completed data need no collection to query.

To rebuild only the metrics and joins:

```powershell
python historical_database.py --build-metrics --compare-sources
python validate_historical.py
python -m pytest -q
```

To query or export school-level records:

```powershell
python historical_database.py --sql "SELECT source, COUNT(*) FROM daily_temperature GROUP BY source"
python historical_database.py --sql "SELECT * FROM school_heat_profiles WHERE school_year='2024-25' AND threshold_f=95" --output profiles_2024_25_95F.csv
```

## Provider documentation

- PRISM bulk extraction and limits: https://prism.oregonstate.edu/explorer/bulk.php
- PRISM day definition: https://prism.oregonstate.edu/explorer/
- PRISM terms/acknowledgment: https://prism.oregonstate.edu/terms/
- Daymet Single Pixel API: https://daymet.ornl.gov/single-pixel-tool-guide
- Daymet calendar and modeling: https://daymet.ornl.gov/overview
- CDE historical enrollment: https://www.cde.ca.gov/ds/ad/fileshistenr8122.asp
- CDE historical enrollment fields: https://www.cde.ca.gov/ds/ad/fsenrps.asp
- CDE current Census Day enrollment: https://www.cde.ca.gov/ds/ad/filesenrcensus.asp
- CDE current Census Day fields: https://www.cde.ca.gov/ds/ad/fsenrcensus.asp
- CDE official FRPM: https://www.cde.ca.gov/ds/ad/filessp.asp

Acknowledge source providers when publishing derived results and retain the version/retrieval metadata with exports.

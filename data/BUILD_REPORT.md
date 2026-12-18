# Completed historical database

The subsequent PRISM update continues daily coverage from July 1, 2025 through December 16, 2026. See the [recent PRISM validation report](recent_prism/validation.json) for the additional coverage.

Built December 17, 2026. All temperature values are from downloaded public provider responses. The historical database is complete for the fixed current-school cohort and each source's supplied calendar.

| Item | Verified count/coverage |
|---|---:|
| Current active California public elementary schools | 5,842 across 58 counties |
| Historical period | August 1, 2014–June 30, 2025 |
| Academic-year metric windows | 2014–15 through 2024–25; eleven August–June windows |
| PRISM extraction cells | 2,092 at 4 km |
| PRISM dates per cell | 3,987 |
| PRISM unique extraction-location/day rows | 8,340,804 |
| PRISM school/day rows exposed by the database | 23,292,054 |
| Daymet distinct requested coordinates | 5,817, extracted from the 1 km raster |
| Daymet dates per coordinate | 3,984 |
| Daymet extraction-location/day rows | 23,174,928 |
| Daymet school/day rows exposed by the database | 23,274,528 |
| Combined school/source/day rows | 46,566,582 |
| Combined individual Tmin/Tmax values at school/source/day level | 93,133,164 |
| Annual school/source/threshold heat metric rows | 385,572 |
| Annual school demographic rows | 64,262 |
| Heat-and-demographic joined profile rows | 385,572 |
| Shared-date source comparison rows | 192,786 |
| Annual heat metric rows with complete source-calendar Tmax coverage | 385,572 |
| Missing Tmin or Tmax values after temperature QC | 0 |
| Inverted Tmin/Tmax pairs after QC | 0 |

Schools sharing an extraction location reuse stored temperatures. The large school/day counts are relational views over compact physical tables; they are not all stored as duplicate rows. Daymet's three fewer dates are December 31 in the leap years 2016, 2020 and 2024. February 29 is retained. All delivered source/year partitions are listed with hashes in `historical_validation.json`.

## Demographic joins

Annual Census Day enrollment, race/ethnicity and gender counts, plus official FRPM counts/fractions, are linked by zero-padded CDS code and matching academic year. The fixed cohort is retained for every year, including rows with no historical demographic match. There are 1,893 school/year rows without a usable FRPM fraction; they remain missing.

| Academic year | Enrollment records matched | FRPM records matched | Cohort schools |
|---|---:|---:|---:|
| 2014–15 | 5,513 | 5,513 | 5,842 |
| 2015–16 | 5,551 | 5,551 | 5,842 |
| 2016–17 | 5,590 | 5,589 | 5,842 |
| 2017–18 | 5,621 | 5,621 | 5,842 |
| 2018–19 | 5,658 | 5,658 | 5,842 |
| 2019–20 | 5,683 | 5,683 | 5,842 |
| 2020–21 | 5,704 | 5,704 | 5,842 |
| 2021–22 | 5,737 | 5,737 | 5,842 |
| 2022–23 | 5,758 | 5,758 | 5,842 |
| 2023–24 | 5,768 | 5,768 | 5,842 |
| 2024–25 | 5,787 | 5,787 | 5,842 |

Missing historical matches can reflect schools opening later, identifier changes or other reporting differences. No specific cause is inferred for an unmatched row. Enrollment and FRPM have their own denominators; CDE's 2023–24 enrollment schema change is retained in `enrollment_definition`.

## Validation

- All 12 automated tests passed, including Daymet leap-year decoding, missing-day spell boundaries, suppression handling and CDE enrollment dimension filters.
- Full-data date coverage, unique extraction-location/date keys, school/date coverage, annual key uniqueness, temperature ordering, heat-count bounds, FRPM bounds and join cardinality passed.
- No school/source/year/threshold heat metric rows are missing from the requested cohort.
- An independent check at 500 PRISM locations on September 1, 2024 compared bulk extraction with the original raster. Maximum absolute difference was 0.05°C, consistent with bulk values rounded to 0.1°C. The cross-check record is in `source_checks/historical_raster_crosscheck.json`.
- Demographic checks found no negative enrollment, no FRPM count exceeding its FRPM denominator, and no mismatch between complete race-category totals and the corresponding enrollment total.

## Files and interpretation

The full historical database uses the Parquet files under `historical/`, the school/source-location mapping, and the DuckDB views provided by `historical_database.py`. The wide joined table is `school_heat_profiles.parquet`. Read `HISTORICAL_DATA.md` before interpreting trends or equity comparisons.

The original `heat.sqlite`, `historical_metrics.csv` and `recent_metrics.csv` retain the ten-date verification snapshot: September 1–7, 2024 and December 14–16, 2026, with 116,840 individual temperature observations. They are separate from the completed historical database and are not its query entry point.

Current locations are used for every historical year. The cohort does not reconstruct closed historical schools, school relocations or enrollment-weighted individual exposure. August–June windows include noninstructional days. PRISM and Daymet represent different grids and may differ in day definition and numeric precision. Heat thresholds are exploratory, not official school closure criteria. Raw source caches are excluded from Git; provenance, parameters, response hashes and data-table checksums are retained for reproduction.

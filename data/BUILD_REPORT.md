# Verification snapshot

Built December 17, 2026. This is real downloaded PRISM data, not synthetic demonstration weather.

| Item | Included coverage/count |
|---|---|
| Schools | 5,842 current active California public elementary schools; CDE SOC 60/61 |
| Valid school coordinates | 5,842 |
| Historical dates | September 1–7, 2024 inclusive |
| Recent dates | December 14–16, 2026 inclusive |
| Temperature source | PRISM AN, 4 km |
| Raster assets | 20; Tmin and Tmax for 10 dates |
| School-variable-date observations | 116,840 |
| Valid observations | 116,840 |
| Daily paired school records | 58,420 |
| Historical metric export | 17,526 rows: 5,842 schools × 3 thresholds |
| Recent metric export | 17,526 rows: 5,842 schools × 3 thresholds |

Do not infer continuous coverage between the oldest and newest asset dates. No other dates are populated. Neither annual counts nor trends can be inferred from these two short periods.

Validation: six automated tests passed. SQLite integrity and foreign-key checks passed. All observations in this snapshot passed extraction quality checks. No paired daily Tmin exceeded Tmax. Both CSV row counts and complete-period flags were checked. Sources, raw archive hashes and raster metadata are in the manifest and database. PRISM provider model/release metadata are retained in `provider_metadata.json`.

To keep the download compact, the delivery ZIP excludes the national raster ZIPs. They remain reproducible from `raster_manifest.csv` URLs; the CLI will download them if needed. The original CDE directory snapshot is included. Its hash is stored with every school record. The separate Daymet API availability check is evidence of 2025 availability at one point, not part of the PRISM observation database.

Full historical collection, automatic Daymet ingestion, annual demographic joins, calendar-specific instructional exposure and dashboard work are not completed in this snapshot. See `TIME_RANGE.md` and `study_config.json` for the recommended next collection period.

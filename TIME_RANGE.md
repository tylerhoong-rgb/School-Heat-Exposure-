> Implementation update: the recommended historical collection, annual demographic joins and Daymet ingestion are now complete. See `data/BUILD_REPORT.md` for the final verified coverage. The original ten-date SQLite snapshot remains separate.

# Recommended study period

Checked December 17, 2026.

Use **school years 2014–15 through 2024–25** as the primary common period. Collect continuous daily temperatures from August 1, 2014 through June 30, 2025; retain summer observations too so alternative academic calendars and full calendar-year summaries can be computed later. An August–June window is a planning proxy, not an actual instructional calendar.

| Source | Available/relevant coverage | Consequence |
|---|---|---|
| PRISM daily temperature | 1981 to present; 4 km and 800 m downloads; recent grids revised | Covers the entire main period and recent monitoring |
| Daymet V4 R1 daily temperature | Continental North America starts 1980; 2025 available | Latest complete shared calendar year is 2025; latest complete shared August–June school year is 2024–25 |
| CDE FRPM school-level data | Separate annual files 2014–15 to 2025–26 under the linked 2014-to-current structure; older structures also exist | 2014–15 is a practical starting point for a consistent file structure, not a guarantee that all measurement/reporting rules are unchanged |
| CDE enrollment/demographics | Historical school files and newer Census Day files; 2025–26 release available | Match the correct academic year; harmonize schema changes and TK reporting changes |
| CDE school directory | Live current snapshot, not an annual historical archive | Current-school coordinates support historical site exposure; they do not reconstruct historical school populations |

This is a recommendation based on source overlap and useful coverage, not a provider-mandated period. It provides 11 school years while avoiding an unnecessarily large 1981–present first collection. A decade is useful for recent variation and equity comparisons; use a longer record for robust climate trend claims.

For climate anomalies, optionally collect a separate **1991–2020** baseline from both temperature sources. Calculate each source's baseline independently before comparing anomalies. Threshold hot-day metrics require daily data, not monthly averages.

Keep **2025–26 and current 2026 PRISM observations** in a separate recent layer. The entire 2025–26 academic year cannot yet be compared to Daymet, because that academic year includes 2026 and the Daymet release is annual. PRISM 2026 also contains a rolling window of revisable data. Do not describe a year-to-date count as a complete annual count.

Cross-source comparisons require the same dates, schools, thresholds and period definitions. Daymet retains February 29 but omits December 31 in leap years. Use the intersection of available dates, report the coverage difference, and do not shift its day-of-year labels. Daymet 1 km and PRISM 800 m or 4 km represent different spatial supports; their differences are not an independent validation against weather stations. The included verified PRISM snapshot uses 4 km; evaluate 800 m for the full study before downloading every year.

For equity analysis, join annual enrollment and official FRPM data using zero-padded 14-digit CDS codes and the matching academic year. Keep suppressed/missing values as missing. Do not substitute LCFF Unduplicated Pupil Count poverty measures for the official FRPM series. Do not attach current demographic percentages to past years and describe them as historical demographics. Pandemic years need particular care when interpreting school attendance exposure.

## Checks performed

- Read PRISM's current download documentation and successfully downloaded historical and December 2026 daily grids.
- Read CDE's FRPM listing, including annual 2014–15 and 2025–26 files and their linked shared structure.
- Checked the CDE Census Day enrollment release listing for 2025–26.
- Queried the official Daymet single-pixel API for latitude 34.05, longitude −118.25, Tmin/Tmax, year 2025. It returned 365 records spanning day 1 through 365. This checks year availability at one point, not statewide ingestion. The check response is included under `data/source_checks/`.

## Sources

- PRISM coverage, revisions and service: https://prism.oregonstate.edu/documents/PRISM_downloads_web_service.pdf
- Daymet official dataset guide: https://daac.ornl.gov/DAYMET/guides/Daymet_Daily_V4.html
- Daymet API check: https://daymet.ornl.gov/single-pixel/api/data?lat=34.05&lon=-118.25&vars=tmax,tmin&years=2025
- Daymet V4 R1 catalog, temporal end 2025-12-31: https://catalog.data.gov/dataset/daymet-daily-surface-weather-data-on-a-1-km-grid-for-north-america-version-4-r1
- Daymet calendar: https://daymet.ornl.gov/overview
- CDE FRPM annual files: https://www.cde.ca.gov/ds/ad/filessp.asp
- CDE Census Day enrollment: https://www.cde.ca.gov/ds/ad/filesenrcensus.asp
- CDE annual enrollment documentation: https://www.cde.ca.gov/ds/ad/enrolldowndata.asp
- CDE current directory: https://www.cde.ca.gov/ds/si/ds/pubschls.asp

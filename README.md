# California School Heat Exposure

## Team

<table>
  <tr>
    <td align="center"><a href="https://github.com/tylerhoong-rgb"><img src="https://github.com/tylerhoong-rgb.png?size=160" width="80" alt="tylerhoong-rgb"><br><b>tylerhoong-rgb</b></a><br>Repository</td>
    <td align="center"><a href="https://github.com/nothing17777"><img src="https://github.com/nothing17777.png?size=160" width="80" alt="nothing17777"><br><b>nothing17777</b></a><br>Melt Map website</td>
    <td align="center"><a href="https://github.com/RaftlyH"><img src="https://github.com/RaftlyH.png?size=160" width="80" alt="RaftlyH"><br><b>RaftlyH</b></a><br>Kaggle dataset</td>
  </tr>
</table>

A historical temperature and school-demographics database for **5,842 active California public elementary schools**, covering **school years 2014–15 through 2024–25**. The project converts daily PRISM and Daymet temperatures into school-level heat metrics and links them to matching annual enrollment, race/ethnicity and student poverty data.

See [data/BUILD_REPORT.md](../data/BUILD_REPORT.md) for the verified data counts and coverage, [HISTORICAL_DATA.md](HISTORICAL_DATA.md) for methods and limitations, and [data/demographics/join_coverage.csv](../data/demographics/join_coverage.csv) for annual demographic match rates.

The dataset is also available on [Kaggle](https://www.kaggle.com/datasets/jiahehuang1/california-school-heat-exposure-data), with credit to [RaftlyH](https://github.com/RaftlyH).

## Melt Map: the interactive website

**https://nothing17777.github.io/melt-map/**

An interactive heat map for kids, built from this dataset. Every school is an ice pop, and hot days melt it. It includes school search, yearly and day-by-day maps, projections, school comparisons, games, and a methods page for adults. The code is in [`melt-map/`](https://github.com/tylerhoong-rgb/School-Heat-Exposure-/tree/main/melt-map), and the live site is published from [nothing17777/melt-map](https://github.com/nothing17777/melt-map).

## Credits

- **[nothing17777](https://github.com/nothing17777)**: the Melt Map website
- **[RaftlyH](https://github.com/RaftlyH)**: the [Kaggle dataset](https://www.kaggle.com/datasets/jiahehuang1/california-school-heat-exposure-data) and contributions to this project
- **[tylerhoong-rgb](https://github.com/tylerhoong-rgb)**: the School Heat Exposure repository

**Project repositories**

- [School-Heat-Exposure](https://github.com/tylerhoong-rgb/School-Heat-Exposure-): the data, methods and dashboard
- [melt-map](https://github.com/nothing17777/melt-map): the website, live at https://nothing17777.github.io/melt-map/

## Interactive dashboard

Run the local server from the repository folder:

```powershell
py -m http.server 8000 --bind 127.0.0.1 --directory dashboard
```

Open [http://localhost:8000](http://localhost:8000) and use the school year, data source, threshold and county filters. The map switches between county averages and individual schools. Search by school name or CDS code to open the school details. On macOS/Linux, use `python3` in place of `py`.

The checked-in browser assets include all 5,842 schools and work offline once the repository is downloaded. The app serves static files and requires no database server. To regenerate the assets after updating the source tables, install the project requirements and `pyshp`, then run `python dashboard/build_data.py`. The exporter uses the U.S. Census Bureau’s 2025 cartographic county boundaries. Point selection is also available through the search list and the map supports keyboard panning and zooming.

## Included data

| Dataset | Contents |
|---|---|
| PRISM historical temperatures | Daily minimum/maximum temperatures at the 2,092 distinct 4 km grid cells covering the schools |
| Daymet historical temperatures | Daily minimum/maximum temperatures at 5,817 distinct requested coordinates, extracted from the 1 km grid |
| Annual demographics | Enrollment, race/ethnicity, gender, and official FRPM counts/fractions matched by CDS code and academic year |
| Annual heat metrics | Days reaching 90°F, 95°F and 100°F; average and peak temperatures; consecutive hot days; hot spells; coverage |
| Joined heat profiles | Annual heat metrics and demographic attributes in one school/year/source/threshold table |
| Source comparison | PRISM–Daymet differences calculated with matching calendar dates |
| Original verification snapshot | The earlier ten-date SQLite database, retained separately from the historical database |

Daily historical data run continuously from **August 1, 2014 through June 30, 2025**. Annual metrics summarize August–June calendar windows, including weekends and holidays. These are historical conditions at today's school locations; they do not reconstruct past school operations or actual student attendance.

## Open and query the database

Install Python 3.11 or newer. In a terminal opened in this repository:

```powershell
py -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python historical_database.py --sql "SELECT source, COUNT(*) FROM daily_temperature GROUP BY source"
```

On macOS/Linux, use `python3` to create the environment and `.venv/bin/python` afterward.

The physical historical database uses compact Parquet tables. The query command opens DuckDB views named `schools`, `school_cells`, `grid_daily`, `daily_temperature`, `annual_demographics`, `annual_heat_metrics` and `school_heat_profiles`. No database server is required.

Export a selected set of joined profiles to Excel-compatible CSV:

```powershell
.venv\Scripts\python historical_database.py --sql "SELECT * FROM school_heat_profiles WHERE school_year='2024-25' AND threshold_f=95" --output profiles_2024_25_95F.csv
```

For an individual school, use its 14-digit CDS code:

```sql
SELECT date, source, tmin_c, tmax_c
FROM daily_temperature
WHERE school_id='YOUR_14_DIGIT_CDS_CODE'
ORDER BY source, date;
```

## Rebuild and validate

The completed tables are included; querying them does not require downloading the providers' source files again. To reproduce collection and calculation:

```powershell
.venv\Scripts\python run_historical.py
```

This resumes/downloads missing public-source responses into a sibling `heat-cache` folder, harmonizes demographics, writes temperature partitions, rebuilds metrics and validates results. Collection takes time and downloads substantial data. The cache is excluded from Git.

To recalculate only the metrics and validate already-collected data:

```powershell
.venv\Scripts\python historical_database.py --build-metrics --compare-sources
.venv\Scripts\python validate_historical.py
.venv\Scripts\python -m pip install pytest
.venv\Scripts\python -m pytest -q
```

## Interpretation

- Daymet omits December 31 in leap years while retaining February 29. Coverage fields distinguish its calendar from the Gregorian calendar; cross-source comparisons exclude those dates from both products.
- PRISM's bulk extraction reports to 0.1°C and Daymet to 0.01°C. Resolution, rounding and day-definition differences can affect threshold counts.
- Missing or suppressed demographic data remain missing. Newer schools often lack records in earlier years. Do not replace missing values with zero.
- CDE changed its enrollment file structure in 2023–24. TK and adult-enrollment treatment differ across structures; the data retain the definition used.
- The current school cohort uses CDE elementary-school codes 60/61, including charters. K–12 combination schools are a separate category. School locations and administrative addresses are not individual student exposures.
- Heat metrics describe modeled outdoor air temperature, not classroom conditions, pavement temperatures, heat index or WBGT. The exploratory thresholds are not school closure criteria.

## Future heat projections

The [projection methods and comparison](PROJECTIONS.md) describe the custom PRISM model, its LOCA2 climate inputs, and evaluation on held-out school years. The `school_heat_projections` view supplies average hot days, change from baseline, and model spread for 2035–36 through 2054–55 under SSP2-4.5 and SSP3-7.0.

## Recent PRISM coverage

Daily PRISM coverage continues from July 1, 2025 through December 16, 2026 for all 5,842 schools. Query these temperatures through `daily_temperature` with `source = 'PRISM-4km-bulk'`. The [validation report](../data/recent_prism/validation.json) records the downloaded responses, file checksums, and coverage. PRISM revises recent grids for about six months. See the [provider update calendar](https://prism.oregonstate.edu/calendar/).

The `recent_prism_heat_metrics` view includes heat metrics at 90°F, 95°F and 100°F for 2025–26 and for the observed portion of 2026–27. The `observed_through` and `complete_school_year` fields identify partial results. The windows use August through June, including weekends and holidays.

```powershell
.venv\Scripts\python historical_database.py --sql "SELECT school_year, observed_through, complete_school_year, COUNT(*) FROM recent_prism_heat_metrics GROUP BY ALL"
.venv\Scripts\python recent_prism.py --end 2026-12-16
```

The collection command uses its date-specific cache. To retrieve updated PRISM releases for the same period, run it with a fresh `--cache` directory. For a later update, use the latest published date as `--end`.

The [original SQLite verification snapshot](SNAPSHOT_PIPELINE.md) remains available for the smaller learning workflow.

## Sources

- [PRISM bulk extraction](https://prism.oregonstate.edu/explorer/bulk.php)
- [Daymet Single Pixel API](https://daymet.ornl.gov/single-pixel-tool-guide)
- [CDE school directory](https://www.cde.ca.gov/ds/si/ds/pubschls.asp)
- [CDE historical enrollment](https://www.cde.ca.gov/ds/ad/fileshistenr8122.asp)
- [CDE Census Day enrollment](https://www.cde.ca.gov/ds/ad/filesenrcensus.asp)
- [CDE official FRPM data](https://www.cde.ca.gov/ds/ad/filessp.asp)

Provider URLs, response/file hashes and retrieval information accompany the data. See [HISTORICAL_DATA.md](HISTORICAL_DATA.md) for field definitions, calendar handling and acknowledgment guidance.

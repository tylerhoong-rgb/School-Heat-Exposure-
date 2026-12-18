# Melt Map

**How melty is your school?** An interactive heat map for kids. Every one of California's 5,842 public elementary schools is an ice pop, and every hot day melts it a little more.

**Play it: https://nothing17777.github.io/melt-map/**

![Melt Map](share.png)

## What's inside

- **Map.** Find your school, pick any year from 2014–15 to now, or look at the 2035–55 projections. Change a "hot day" to 90, 95 or 100°F. Open a school for its full history, a square for every day, and a side-by-side comparison.
- **Day by day.** Watch the real daily highs sweep across the state while the pops melt.
- **Guess game.** Two schools, one question: which had more hot days?
- **Cool the yard.** A pretend schoolyard where shadows move with the sun.
- **Stick jar.** Ten jokes to collect by exploring.
- **Grown-ups.** Findings, settings, a county table, a CSV download, methods, limits and sources.

## Run it

No build step and no dependencies. From this folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Where the numbers come from

All data is from [School-Heat-Exposure](https://github.com/tylerhoong-rgb/School-Heat-Exposure-), which documents the PRISM, Daymet, Cal-Adapt LOCA2 and California Department of Education sources. `tools/build_data.py` packs it into `data/` and stops if the daily temperatures don't reproduce the published hot-day counts for every year, threshold and grid cell.

Temperatures are modeled outdoor air, August to June, weekends and holidays included. They are not classroom temperatures. Melt levels are names made up for this site, not safety limits.

## Files

| File | What it does |
|---|---|
| `js/pop.js` | Draws the ice pop at any melt level |
| `js/map.js` | WebGL heat layer, canvas map, pan and zoom |
| `js/data.js` | Loads and looks up the packed data |
| `js/app.js` | Search, years, cards, day by day |
| `js/game.js`, `js/yard.js`, `js/jar.js` | The games and the stick collection |
| `js/grown.js` | The grown-ups' page |

## Credits

- **[nothing17777](https://github.com/nothing17777)**: the Melt Map website
- **[RaftlyH](https://github.com/RaftlyH)**: the [Kaggle dataset](https://www.kaggle.com/datasets/jiahehuang1/california-school-heat-exposure-data) and contributions to this project
- **[tylerhoong-rgb](https://github.com/tylerhoong-rgb)**: the School Heat Exposure repository

**Project repositories**

- [School-Heat-Exposure](https://github.com/tylerhoong-rgb/School-Heat-Exposure-): the data, methods and dashboard
- [melt-map](https://github.com/nothing17777/melt-map): the website, live at https://nothing17777.github.io/melt-map/

## Ideas borrowed from

[Nicky Case's explorables](https://github.com/ncase) (data with faces), [The Pudding](https://pudding.cool/) (open with one question), [earth.nullschool.net](https://github.com/cambecc/earth) (let the map fill the screen). No code was copied from them.

Fonts: [Bagel Fat One](https://github.com/JAMO-TYPEFACE/BagelFat) and [Andika](https://software.sil.org/andika/), which SIL designed for beginning readers. Both use the SIL Open Font License, included in `fonts/`.

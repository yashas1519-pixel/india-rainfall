# India Rainfall · 1901–2025

Daily rainfall for every place in India, for every day from 1 January 1901 to 31 December 2025.
The source is the India Meteorological Department's (IMD) 0.25° gridded rainfall dataset.
Search any city, village, district or state, pick any date, and get the answer in milliseconds.
It's a free static website with no server and no login.

**Live site: https://india-rainfall.india-rainfall-web.workers.dev**

![Overview: Mumbai on 27 May 2025, 241 mm, thunderstorm scene](docs/screenshots/overview-storm.jpg)

| Sunny day | Map | Trends | Phone |
|---|---|---|---|
| ![Jaipur on a dry day](docs/screenshots/overview-sunny.jpg) | ![Map of India with Pune district highlighted](docs/screenshots/map.jpg) | ![125 years of rainfall for Pune district](docs/screenshots/trends.jpg) | ![Phone layout](docs/screenshots/phone.jpg) |

---

## Contents

- [Features](#features)
- [How to use the site](#how-to-use-the-site)
- [How it works](#how-it-works)
- [Quick start (prebuilt data)](#quick-start-prebuilt-data)
- [Build the data yourself](#build-the-data-yourself)
- [Run, test and deploy the website](#run-test-and-deploy-the-website)
- [Repository layout](#repository-layout)
- [Reading the numbers correctly](#reading-the-numbers-correctly)
- [Updating for a new year](#updating-for-a-new-year)
- [Data sources and licences](#data-sources-and-licences)

---

## Features

- **Every place, every day, 125 years.** 4,964 grid cells × 45,656 days of IMD rainfall (1901–2025).
- **Search** for 548,893 places: cities, towns, villages and localities from GeoNames, plus 36 states/UTs and 735 districts.
  Old names work, like *Bombay* or *Poona*. "lat, lon" coordinates work too.
- **District, state and all-India averages**, area-weighted from the grid. Click your way from a place to its district, then its state.
- **The day in plain words:** IMD's intensity categories run from *Sunny · No rain* to *Extremely heavy rain*.
  The month is compared with its 1971–2020 normal (*Excess*, *Normal*, *Deficient* …).
- **Weather scenes:** the background changes with the rain (sunny, cloudy, light rain, rain, thunderstorm with lightning),
  with smooth cross-fades and animated numbers.
- **Views:**
  - **Overview:** the day, a 7-day strip, the month's numbers, and district/state/India cards.
  - **Trends:** monthly bars against normal, 125 years of annual totals, and a calendar heat-map of every day.
  - **Map:** rain across India for a day, month or year, smoothly shaded and drawn with Survey of India's national and
    state boundaries (switch to **Grid** for the raw 27 km cells); pick any year from the dropdown between the ‹ › arrows.
    The **region menu** zooms to one state, with its district lines and a count of that state's cells only (`&area=KA`).
    Below the map, **State averages** (or a zoomed state's **District averages**) lists every state's or district's
    rainfall for the chosen day, month or year against its normal or 100-year mean, sortable, with a CSV download.
    In Year mode, **vs 100-yr mean** colours each cell by how far its annual total was from its average over the 100 years
    before that year (from 2001, when 100 earlier years exist). Link straight to it with
    `?view=map&map=year-vs-mean&date=2025-12-31`.
    **Rainy days** maps how many days each cell had at least 2.5 mm (IMD's rainy day) in any year from 1901, with a
    chart of the yearly average for India or the chosen state (1901–2025) and a table by state or district against the
    100 years before. Link: `?view=map&map=rainy-days&date=2025-12-31`.
  - **Calendar:** date picker and quick jumps.
  - **About:** sources, caveats and licences.
- **Guided tour** for first-time visitors. Replay it with the **?** button.
- **Shareable links:** the URL holds the place, date and view, e.g. `?region=district:MH-pune&date=2005-07-26&view=trends`.
- **Fast and light:** about 54 KB of JavaScript (gzipped) at first load. A location's full 125-year history is about 22 KB.
  No map library, no tracking, no third-party requests.
- **Responsive:** works on desktop, tablet and phone. Respects *reduced motion*.

## How to use the site

1. **Search** with the 🔍 button, `/` or `Ctrl K`. Type a city, village, district or state.
2. **Pick a date** with the 📅 button, or step day by day in the 7-day strip (click, ← →, or swipe).
3. **Read the day:** the headline gives the intensity. The big card shows that day's rain, the month's total, the month
   against its normal, and its rainy days.
4. **Zoom out** with the **District**, **State** and **All-India** cards. Click one to open it.
5. **Explore** with **Trends** (history), **Map** (all of India) and **Calendar** in the sidebar (the bottom bar on phones).
6. **Save** places with **+**. They're stored only in your browser.

The **?** button replays the step-by-step tour.

## How it works

The whole site is static files on a free CDN, with no backend and no database.
A one-time Python pipeline cuts IMD's yearly files into small per-location files ("shards"). The browser downloads
only the file it needs and does all the maths itself, in about 1–3 ms.

```
IMD yearly NetCDF (125 files, 3.2 GB) ─ pipeline/download.py ─────────► raw/
geoBoundaries + GeoNames ───────────── pipeline/download_external.py ─► external/

raw/       ─ build_shards.py  ─► data/v2025/cells/ maps/ regions/india.bin   (one file per grid cell, per month, …)
external/  ─ build_regions.py ─► data/v2025/regions/state|district/         (area-weighted averages)
           ─ build_places.py  ─► data/v2025/places/                         (search index, sharded by first letters)
raw/ + regions ─ build_rainy_days.py ─► data/v2025/maps/rainy_days.bin, regions/rainy_days.bin
             verify.py        ─► checks everything against the raw IMD files

web/ (Svelte) ─ npm run site ─► site/ = app + data ─ npm run deploy ─► Cloudflare (free static hosting)
```

The key idea is to reorganise the data **by location**. IMD publishes one file per year, so one place's history is spread over
125 files. After the build, a place's whole history is **one ~22 KB file**: 45,656 daily values as 16-bit integers in 0.1 mm, gzipped.
The exact format of every file is in [pipeline/FORMAT.md](pipeline/FORMAT.md).

| What | Numbers |
|---|---|
| Built data | 11,775 files, 281 MB (under Cloudflare's free 20,000-file limit) |
| Per location | about 22 KB (max 45 KB), the full 1901–2025 daily history |
| First page load | about 54 KB JS + 5 KB CSS (gzipped); other views load on demand |
| Answer time | browser maths 1–3 ms; data file ~80–90 ms from Cloudflare's edge cache, 200–400 ms on a cold edge, ~1–6 ms when cached in the browser (measured from India) |

**Tech:** Svelte 5, Vite, TypeScript, uPlot (long charts), canvas (map, rain and lightning), self-hosted Plus Jakarta Sans.
The pipeline uses Python with numpy, scipy and shapely.

## Quick start (prebuilt data)

You need Node.js 22.12 or newer (Vite runs on 20.19+, but the Cloudflare deploy tool needs 22.12+).

```bash
git clone https://github.com/yashas1519-pixel/india-rainfall.git
cd india-rainfall
```

1. Download **`data-v2025.zip`** from the [`data-v2025` release](https://github.com/yashas1519-pixel/india-rainfall/releases/tag/data-v2025)
   and unzip it in the repository root, so that you get `data/v2025/meta.json`:

   ```bash
   curl -L -o data-v2025.zip https://github.com/yashas1519-pixel/india-rainfall/releases/download/data-v2025/data-v2025.zip
   unzip data-v2025.zip
   ```

   The zip predates the Map's **Rainy days** view. Without its two files (step 5a below, which needs the raw IMD files)
   the site works as before and simply doesn't offer that option.

2. Start the website:

   ```bash
   npm --prefix web install
   npm --prefix web run dev
   ```

   Then open http://localhost:5173.

## Build the data yourself

This takes about 1 hour, mostly the IMD download, and about 4 GB of disk. You need Python 3.10+.

```bash
python3 -m pip install -r pipeline/requirements.txt
```

Then run these in order from the repository root:

| Step | Command | Time | Output |
|---|---|---|---|
| 1. IMD rainfall, 1901–2025 | `python3 -I pipeline/download.py` | ~50 min | `raw/RF25_ind{year}_rfp25.nc`, 125 files, 3.2 GB |
| 2. Boundaries + place names | `python3 -I pipeline/download_external.py` | ~1 min | `external/`, ~140 MB |
| 3. Cells, maps, all-India | `python3 -I pipeline/build_shards.py` | ~1 min | `data/v2025/` |
| 4. Districts and states | `python3 -I pipeline/build_regions.py` | ~30 s | `data/v2025/regions/` |
| 5. Place search | `python3 -I pipeline/build_places.py` | ~15 s | `data/v2025/places/` |
| 5a. Rainy days per year | `python3 -I pipeline/build_rainy_days.py` | ~5 s | `data/v2025/maps/rainy_days.bin`, `regions/rainy_days.bin` |
| 5b. Map boundaries (only if they change) | `python3 -I pipeline/build_boundaries.py` | ~40 s | `web/public/geo/india-boundaries.json` (committed) |
| 6. Check everything | `python3 -I pipeline/verify.py` | ~10 s | exits 0 if all checks pass |

Notes:
- **Re-running:** `download.py` can be re-run safely. It skips years already downloaded, retries failures, and checks every file
  (365/366 days, the 135 × 129 grid, the time axis). `python3 -I pipeline/download.py --verify-only` re-checks what's on disk.
- **Rebuild order:** step 3 keeps the region and place files from an earlier build, but **re-run steps 4–5 whenever step 3 changes the
  rainfall values**, because their series are derived from it.
- **What `verify.py` checks:**
  - random values against the raw NetCDF (within the 0.1 mm rounding);
  - daily maps against cell files, and monthly and annual sums;
  - the 1971–2020 normals;
  - the all-India and region weighted means;
  - the shard index and the place search.
- **Sanity check:** the 1971–2020 all-India June–September mean from this data is **858.9 mm**, against IMD's official long-period
  average of 868.6 mm.

## Run, test and deploy the website

All commands run from the repository root (or drop `--prefix web` inside `web/`).

```bash
npm --prefix web install
npm --prefix web run dev       # dev server on http://localhost:5173, serves ../data at /data
npm --prefix web run check     # svelte-check + TypeScript
npm --prefix web test          # vitest (89 tests)
npm --prefix web run build     # production build to web/dist
npm --prefix web run site      # build + assemble ../site = web/dist + ../data
```

### Deploy to Cloudflare (free)

The site is deployed with **Cloudflare Workers Static Assets**. Static requests are free and unlimited, and the free plan allows
20,000 files of up to 25 MiB each. The only code is a 10-line Worker ([web/worker/assets.js](web/worker/assets.js)) that runs for `/assets/*`
(and for requests that match no file) so that a 404 is never cached; see *Propagation* below.

```bash
npx --prefix web wrangler login    # once: sign in to your Cloudflare account in the browser
npm --prefix web run deploy        # builds, assembles site/, uploads only changed files
```

- **Configuration:** [web/wrangler.jsonc](web/wrangler.jsonc) sets the project name, which becomes `<name>.<your-subdomain>.workers.dev`.
  [web/public/_headers](web/public/_headers) sets the cache rules: app files for a year (their names change every build), data for 7 days, `index.html` never.
- **First deploy:** the upload of ~11,800 files takes a couple of minutes. Later deploys upload only what changed, so a code-only change takes ~2 s.
- **Propagation:** right after an upload, new files can return 404 for a minute or two while Cloudflare distributes them. The Worker
  sends those 404s with `Cache-Control: no-store` (found app files keep the year-long cache), so a visitor who hits one recovers on a
  plain reload. Requests that reach the Worker count towards the Workers free plan's daily request limit; browsers cache app files for a
  year, so that is roughly 10 requests per new visitor.
- **Other free hosts:** GitHub Pages (≤ 1 GB site, via an Actions artifact) also fits. Use any host that serves static files with
  correct `Content-Length`. The app gunzips the `.bin` files itself, so host-side compression is optional.

## Repository layout

```
.
├── README.md                 this file
├── LICENSE                   MIT (code); data licences are listed below
├── PLAN.md                   design notes, decisions and measurements
├── docs/screenshots/         images used in this README
├── pipeline/                 Python data pipeline
│   ├── download.py               IMD yearly NetCDF files → raw/
│   ├── download_external.py      geoBoundaries + GeoNames → external/
│   ├── build_shards.py           raw/ → data/v2025: cells/, maps/, grid.bin, regions/india.bin, meta.json
│   ├── build_regions.py          district/state area weights and averages → data/v2025/regions/
│   ├── build_places.py           place-name search index → data/v2025/places/
│   ├── build_rainy_days.py       rainy days (≥ 2.5 mm) per cell, state and district per year → data/v2025/
│   ├── verify.py                 checks the built data against the raw files
│   ├── FORMAT.md                 exact data format: the contract between pipeline and web
│   └── requirements.txt
└── web/                      website (Svelte 5 + Vite + TypeScript)
    ├── src/
    │   ├── App.svelte            layout, URL state, data loading
    │   ├── components/           top bar, search, date picker, week strip, cards, scene, tour
    │   ├── views/                Overview, Trends, Map, Calendar, About
    │   └── lib/                  data loading, IMD rules, regions, places, scenes, effects (+ tests)
    ├── public/_headers           Cloudflare cache headers
    ├── scripts/site.mjs          assembles ../site for deployment
    ├── vite.config.ts            dev server also serves ../data at /data
    └── wrangler.jsonc            Cloudflare deploy config
```

These folders are created by the build and are not in git: `raw/`, `external/`, `data/`, `site/`, `pipeline/out/`.

## Reading the numbers correctly

- **Grid-cell averages:** each value is the **average over a ~27 km (0.25°) grid cell**, interpolated by IMD from rain gauges. It isn't a
  single gauge reading, so a local downpour can be higher than its cell.
- **Day boundary:** **a "day" is the 24 hours ending 8:30 am IST on that date** (IMD's convention). Rain in the afternoon or night counts
  under the next day. For example, Mumbai's deluge on the afternoon of 26 July 2005 appears under **27 July** (423–733 mm in the Mumbai cells).
- **Smoothing:** the grid smooths very wet narrow strips such as the Western Ghats and the Kerala coast. Kerala's 1971–2020 mean is 2,445 mm a year in this
  data, against about 3,000 mm in station-based figures. A cell can also lean wetter or drier than the town it's named after.
  Pune's cell, for example, leans towards the ghats.
- **Places and cells:**
  - A place uses its **nearest land cell**; coastal points snap to land within 3 cells.
  - A place found through search keeps **its own district** (from GeoNames), even when its grid cell lies mostly in a neighbouring district.
- **District and state boundaries:**
  - Districts are the **2021 set** (735 districts).
  - Island districts and states (Andaman & Nicobar, Lakshadweep) are outside IMD's grid, so there's no data for them.
  - The source contains a placeholder "district" for Gilgit-Baltistan and Aksai Chin. It's never shown, and its cells count towards Ladakh.
- **Revisions:** IMD may revise recent years (2025). The pipeline can be re-run to pick up new files.

**Map boundaries:** India's external boundary and the state lines come from Survey of India's boundary data (2018, via
DataMeet), simplified to ~1 km; the Jammu & Kashmir / Ladakh line (2019) comes from the DataMeet state file. The smooth
colours are interpolated between grid points and clipped to that outline; every number (cell values, counts, averages) comes
from the grid cells themselves. For India's authoritative boundaries, refer to the Survey of India.

## Updating for a new year

When IMD publishes a new year (e.g. 2026):

1. In `pipeline/download.py`, set `LAST = 2026` and run it. It only fetches the new year.
2. In `pipeline/build_shards.py`, set `LAST_YEAR = 2026`. Use a new data folder name so browsers don't mix old and new files,
   e.g. `--out data/v2026`, with `"version": "v2026"`. The default `--data` paths in `build_regions.py`, `build_places.py`, `build_rainy_days.py` and `verify.py` need the same change.
3. Run steps 3–6 above.
4. In `web/src/lib/data.ts`, set `DATA_VERSION = 'v2026'`, then deploy.

## Data sources and licences

| Data | Source | Licence / terms |
|---|---|---|
| Daily gridded rainfall, 0.25°, 1901–2025 | [India Meteorological Department, Pune](https://imdpune.gov.in/cmpg/Griddata/Rainfall_25_NetCDF.html) | Free download from IMD, subject to IMD's terms and disclaimer. Please cite the paper below |
| District boundaries (ADM2, 2021) | [geoBoundaries gbOpen IND](https://www.geoboundaries.org/), from Pathways Data Pvt. Ltd. and the Local Government Directory | ODbL 1.0 |
| State boundaries (ADM1) | DataMeet India community, via geoBoundaries | CC BY 2.5 IN |
| Map border and state lines | [Survey of India](https://indiamaps.gov.in/soiapp/) (2018), via [DataMeet](https://github.com/datameet/maps/tree/master/Survey-of-India-Index-Maps) | Survey of India's terms |
| Place names | [GeoNames](https://www.geonames.org/) | CC BY 4.0 |
| Typeface | Plus Jakarta Sans | SIL Open Font License 1.1 |

- **ODbL:** the district and state rainfall averages are a database derived from ODbL data, so they're published under **ODbL 1.0**.
  This applies to the files in `data/v2025/regions/` and to the release zip.
- **No boundary geometry is shipped:** polygons are used only to compute the averages.
- **Code:** the source code and documentation in this repository are under the [MIT licence](LICENSE).

**Please cite the IMD dataset** if you use these numbers:

> Pai D.S., Latha Sridhar, Rajeevan M., Sreejith O.P., Satbhai N.S. and Mukhopadhyay B. (2014). Development of a new high spatial
> resolution (0.25° × 0.25°) long period (1901–2010) daily gridded rainfall data set over India and its comparison with existing
> data sets over the region. *MAUSAM*, 65(1), 1–18.

*IMD's disclaimer applies:* IMD cannot guarantee the data are correct in all circumstances, and accepts no liability for any error or omission
or for any loss or damage arising from their use. The same applies to this project.

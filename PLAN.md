# India Rainfall Dashboard — Plan

Source data: IMD Pune, daily gridded rainfall 0.25° × 0.25°, 1901–2025
(https://imdpune.gov.in/cmpg/Griddata/Rainfall_25_NetCDF.html). Cite Pai et al. (2014), MAUSAM 65(1), 1–18.

## What we decided

| Question | Decision |
|---|---|
| Who uses it | Run locally first, then host publicly |
| Cost | Zero: no paid API, no AI, no paid server, free hosting |
| How people ask | Search a place, click the map, pick a district or state, pick a date or range |
| Locations | Lat/lon or map click, city/town names, district averages, state and all-India averages |
| Time detail | Daily, monthly and yearly, all years 1901–2025 |
| Speed | Answers in milliseconds |
| Look and feel | Built from the frontend references you will send |

## The core idea: a static site with sharded data

There is **no server and no database at runtime**. A one-time Python build cuts the data into
thousands of small files ("shards"), each holding exactly what one kind of question needs.
The website is plain HTML/JS plus those files on a free CDN host. When someone asks about a
place, the browser downloads **one small file** for that place and computes everything else itself.

Why this meets the requirements:
- **Free:** static hosting costs nothing, and nothing runs on a server.
- **Fast:** one small download per location; all maths happens in the browser in about 1 ms.
- **Scales:** a CDN serves the same files to any number of users.
- **Local = hosted:** the same folder runs on your Mac (`python3 -m http.server`) and online.

## Data facts (confirmed from the downloaded 1901 and 2024 files)

| | |
|---|---|
| Raw download | 125 yearly files, `RF25_ind{year}_rfp25.nc`, 25.4–25.5 MB each, **about 3.2 GB in total** |
| Format | Classic NetCDF. Python's `scipy` reads it directly, so no extra installs are needed |
| Variable | `RAINFALL (TIME, LATITUDE, LONGITUDE)`, float32, mm. Missing = `-999` |
| Time axis | `days since 1900-12-31`, so day 1 = 1 Jan 1901 |
| Grid | 135 × 129 = 17,415 cells, of which **4,964 are land cells with data**, and they have data every day |
| Days | 45,656 (1 Jan 1901 – 31 Dec 2025) |
| 2024 snapshot | 71% of land cell-days are 0 mm; wettest cell-day 660.5 mm |
| One location's full history | 45,656 numbers = 89 KB raw, **about 15–40 KB gzipped** (estimate; a test with synthetic data gave 12–18 KB) |

Values are stored with full float precision. Rounding to 0.1 mm for the shards changes any value by at most
0.05 mm, which is finer than a rain gauge reads.

The data isn't the problem; its layout is. IMD splits files **by year**, so one place's history
is spread over 125 files. We re-cut it **by location** (and by month, for maps).

## Shard layout

```
site/
  index.html, assets/…                 frontend (built from your references)
  data/
    meta.json                          start date, number of days, grid origin, scale factors, data version
    grid.bin.gz                        land-cell index: snaps any lat/lon to the nearest land cell
    cells/{lat}_{lon}.bin.gz           ~4,900 files: one grid cell's full daily history (1901–2025)
    regions/india.bin.gz               all-India area-weighted daily history
    regions/state/{code}.bin.gz        ~36 files: one per state/UT
    regions/district/{code}.bin.gz     ~780 files: one per district
    maps/daily/{YYYY-MM}.bin.gz        1,500 files: every land cell, every day of that month
    maps/monthly/{YYYY}.bin.gz         125 files: monthly totals for every cell
    maps/annual.bin.gz                 yearly totals for every cell, all years
    maps/normals.bin.gz                1971–2020 monthly normals per cell (for above/below-normal maps)
    places/{first-2-letters}.json.gz   place-name search index, sharded so search loads only a few KB
    boundaries/states.topo.json        simplified outlines for drawing the map
    boundaries/districts.topo.json
```

Encoding:
- Daily values are 16-bit unsigned integers in **0.1 mm** units (max 6,553.4 mm/day, far above
  any record). 65535 means "no data". Files are gzipped at build time; the browser unpacks them with the
  built-in `DecompressionStream` and reads them straight into a `Uint16Array`.
- Monthly and annual totals use whole millimetres (wet north-east cells pass 10,000 mm a year).
- Rough totals: about **7,500 files, about 300–400 MB**.

## How one question is answered

"How much did it rain in Pune on 15 July 2005?"

1. **Find the place** — "Pu…" loads the small `places/pu` shard once. Pune resolves to the
   nearest land cell (18.50°N, 73.75°E), plus its district and state. *< 1 ms after the shard is loaded.*
2. **Fetch one file** — `cells/18.50_73.75.bin.gz` (~20–40 KB) from the CDN.
   *About 20–100 ms the first time on a good connection; about 0 ms after that (cached).*
3. **Read the day** — day index = date − 1 Jan 1901, value ÷ 10 = mm. *Microseconds.*
4. **Everything else on screen comes from the same array** — monthly and yearly totals, the
   1971–2020 normal, % departure and IMD category (Excess / Normal / Deficient …), rainy days
   (≥ 2.5 mm), the heaviest day, and heavy-rain days (≥ 64.5 mm). *Summing 45,656 numbers ≈ 1 ms.*

District, state and all-India questions work the same way, using a `regions/…` file instead.
India maps for a day, month or year load one `maps/…` file and paint ~4,900 cells on a canvas.

The only unavoidable wait is the network request for the *first* look at a location. To make that
feel instant: start fetching while the user is still typing or hovering, cache files with a
service worker, and keep recently used locations in memory.

## Build pipeline (Python, run on the Mac once, then once a year)

| Step | Script | What it does |
|---|---|---|
| 1 | `download.py` | Fetches each year from IMD (POST `RF25.php`), one at a time with a pause; skips years already downloaded; checks that each file opens and has 365/366 days |
| 2 | `build_cells.py` | Loads all years into one array (days × land cells, ~450 MB in RAM), writes `cells/`, `maps/`, `grid`, `meta` |
| 3 | `build_regions.py` | Overlays grid cells on district/state polygons, computes area weights (share of each cell inside the polygon × cos(latitude)), writes `regions/` and saves the weight table |
| 4 | `build_places.py` | Assigns each place in the gazetteer its cell, district and state; writes the sharded `places/` index |
| 5 | `verify.py` | Runs the checks below |

Python libraries: `xarray`, `netCDF4`, `numpy`, `geopandas`, `shapely`.

Facts to keep in mind:
- A value is the **average over a ~27 km cell**, not a rain-gauge reading. The UI says so.
- A coastal town can fall in a sea cell, so it snaps to the nearest land cell.
- Districts smaller than one cell (e.g. Mumbai City) still get a weighted value from the cells they overlap.
- 2025 may be provisional. The yearly rebuild replaces it.

## Checks

- Each raw year has 365/366 days and the expected 135 × 129 grid.
- **Round trip:** 1,000 random (cell, day) values read from the raw NetCDF match the values decoded from the shards, allowing for the 0.1 mm rounding.
- Region weights sum to 1, and every land cell belongs to a state.
- All-India June–September totals land close to IMD's published seasonal figures (close, not identical: IMD builds its official number differently).
- Browser timing for a first-time and a repeat location query.

## Frontend design (from your reference)

Style: full-screen weather photo, frosted-glass panels, large light type, a slim icon sidebar,
a smooth wave curve under a row of values, and stacked glass cards on the right.
**No login**: no avatar, name, bell or logout. Saved places live in the browser (`localStorage`).

### Mapping the reference to rainfall data

The data is historical rainfall, not a forecast or temperature, so each element shows rain:

| Reference element | Our version |
|---|---|
| "Welcome, Calfin Danang" | App name, plus the selected place and date |
| `+` / search / bell / avatar | `+` save place · search (places, districts, states, lat/lon) · date picker. Bell and avatar removed |
| Chip "Weather Forecast" | Chip "Rainfall · 15 Jul 2005" |
| Headline "Storm with Heavy Rain" | IMD intensity of that day: *Sunny · No rain* / *Very light rain* / *Light rain* / *Moderate rain* / *Heavy rain* / *Thunderstorm · Very heavy rain* / *Extremely heavy rain* |
| Description paragraph | Generated sentence, e.g. "Pune got 87.3 mm, heavy rain. July 2005 ended 32% above normal (Excess)." |
| Row of 6 temperatures + wave + weekdays | The 7 days around the selected date: mm per day with an icon. The wave is a smooth curve through those values, and the selected day is highlighted with a light beam. Click or swipe to move day by day |
| Big card "Central Jakarta 10°C" | Selected place + **big mm value** + month total, % of normal, rainy days this month |
| Three small cards (other cities) | The same day at wider scales: **District → State → All-India** (e.g. "Maharashtra · Moderate rain · 21 mm"), or saved places |
| Sidebar icons | Overview (this screen) · Trends (monthly bars vs normal, yearly totals 1901–2025, calendar heat-map) · Map (India map for a day/month/year, click to pick a place) · Calendar (date/range picker) · About (source, citation, caveats) |

### Background that follows the rain

The selected day's rainfall at the selected place picks the scene (IMD daily categories):

| Rain that day | Scene | Animation layer |
|---|---|---|
| 0 mm | Sunny, clear sky over fields | Soft sun glow and light rays, slow cloud drift |
| 0.1 – 2.4 mm (very light) | Partly cloudy | Drifting clouds |
| 2.5 – 15.5 mm (light) | Overcast, light rain | Light rain streaks |
| 15.6 – 64.4 mm (moderate) | Dark clouds, rain | Denser rain, faster |
| ≥ 64.5 mm (heavy and above) | Thunderstorm | Heavy rain, lightning flashes, a subtle screen flash |

- Scenes **cross-fade** (about 600 ms) when the date or place changes; numbers **count up/down** smoothly.
  Panels slide or fade in, and the wave curve re-draws smoothly between days.
- Rain and lightning are drawn on one `<canvas>` overlay above the photo, so the same photo with
  a heavier overlay can cover several categories.
- Week strip, scene and cards all change together when you step through days.

### Keeping it very fast and smooth

- **Svelte + Vite + TypeScript:** compiles to a tiny bundle and has built-in smooth transitions
  and tweened numbers. Target: **< 100 KB of JS gzipped**.
- **No map library, no basemap tiles:** the India map is our own boundary outlines plus ~4,900 cells
  painted on a canvas (d3-geo for the projection only). Faster, and it keeps India's official borders.
- **Charts:** the wave and bars are hand-drawn SVG/canvas; the 45,656-day history uses uPlot (~45 KB, built for huge series).
- **Photos:** 5 scenes in AVIF/WebP at about 100–150 KB each, sized per screen. Only the current scene
  loads at start; the others preload while idle.
- **Animations only use `transform` and `opacity` (GPU-friendly) to stay at 60 fps.** The canvas pauses when the
  tab is hidden. `prefers-reduced-motion` turns the effects into simple fades.
- **Self-hosted font** (a free geometric sans similar to the reference, e.g. Plus Jakarta Sans): no
  third-party requests.
- **Responsive:** on phones the cards stack and the sidebar becomes a bottom bar.
- **Targets:** first screen in under 1 s on 4G, Lighthouse performance ≥ 90.

Photos: free-licence stock photos (Unsplash / Pexels licences allow free use) of Indian landscapes,
paddy fields, Western Ghats and monsoon skies, so the scenes feel local. We don't reuse the reference's
photo. Each photo is picked and downloaded only with your OK.

## Hosting (free tiers checked December 2026)

| Host | Fits our ~7,500 files / ~350 MB? | Notes |
|---|---|---|
| **Cloudflare Workers Static Assets** (recommended) | Yes: 20,000 files and 25 MiB per file allowed | Static file requests are **free and unlimited** and served from Cloudflare's CDN. Deploy from the Mac with `wrangler deploy` (no git repo needed). |
| Cloudflare Pages, Direct Upload | Yes: same 20,000 / 25 MiB limits | Same CDN; sends `Access-Control-Allow-Origin: *`. Cloudflare now points new sites to Workers. |
| **GitHub Pages** via the Actions artifact (fallback) | Yes: site must be ≤ 1 GB | Soft limit of 100 GB/month bandwidth. Needs a public repo on the free plan. The data doesn't have to be committed to git history. |
| Netlify free | Risky | Credit plan: about 15 GB/month of bandwidth in total. Too tight. |
| Vercel Hobby | No | 100 MB upload limit on CLI deploys, 1M requests/month, non-commercial only. |
| Hugging Face datasets | No | CORS and the terms for website use are unclear. |

Plan: **Cloudflare Workers Static Assets**, with GitHub Pages as the backup.
- You create a free Cloudflare account. I set up `wrangler.toml` and a single deploy command.
- Shards are pre-gzipped and served as plain `.bin` bytes, and the browser unzips them. This sidesteps any
  automatic compression by the host. Before the full upload, check one file with `curl -I`.
- Every fetch reads a whole file, so no Range requests are needed. Cloudflare returns full files for ranges, which is fine for us.
- Files are versioned by data year (e.g. `data/v2025/…`) with a long cache lifetime, so browsers and the CDN
  cache hard. The yearly rebuild ships a new version folder.
- Bandwidth check: a typical visit downloads the app plus a few shards, about 0.5–1 MB. Cloudflare's free tier doesn't meter static requests.

## Boundaries and place names (researched December 2026)

### District and state polygons (for averaging)

| Candidate | Districts | Licence | Notes |
|---|---|---|---|
| geoBoundaries gbOpen IND ADM2 | 736 (2021 set, from LGD) | ODbL 1.0 | Best documented. Misses districts created since 2021 |
| bharatlas "Districts (2026)" | Claims 792 (from LGD) | CC BY 4.0 | Most current, but the count and source still need checking |
| DataMeet | ~640 (Census 2011) | CC BY | Too old (before Telangana) |
| GADM / Bhuvan | — | Redistribution not allowed | Not usable |

Plan:
- At build time, check the bharatlas 2026 set: does its district count match LGD's, and does it look right on the map? Use it if it does; otherwise fall back to geoBoundaries ADM2.
- **Build states by merging their districts**, so districts and states always nest exactly.
- **All-India comes from the IMD grid itself**: the area-weighted mean of all 4,964 land cells.
- If geoBoundaries (ODbL) is used, the per-district rainfall files must also be published under ODbL. That's fine for a free site; the About page will say so.
- For rainfall averaging on 27 km cells, a few missing recently split districts barely change the numbers: a new
  district and its parent share almost the same cells.

### India's outline on the map (rules in India)

Publishing a map of India whose **external boundary doesn't match Survey of India (SoI)** is an offence under
the Criminal Law Amendment Act, 1961. The DST 2021 geospatial guidelines replaced approvals with self-certification,
and SoI data is the standard for India's political boundary. None of the open district sets above guarantees an SoI-matching
outer border. So:
- Draw the **visible outer outline from SoI-conformant data** (SoI's Online Maps Portal or the official outline). Never use an
  OSM, Google, Natural Earth or GADM outline.
- Use the district and state polygons for calculations and internal lines.
- Add the disclaimer "External boundary of India as per Survey of India; internal boundaries are indicative" and a
  short self-certification line on the About page.
- Before going public, confirm the outline source and wording with SoI or a lawyer. This plan isn't legal advice.

### Place names (search box)

- **GeoNames** (CC BY 4.0, updated daily). `cities500` covers about 7,330 Indian towns. The India dump `IN.zip` (15 MB)
  includes villages: about 660,000 features in total, most of them populated places.
- Plan: towns and cities from `cities500` rank first. Villages from `IN.zip` (populated places only) are added so
  small places are findable. Alternate spellings are kept (e.g. "Poona" finds Pune).
- Each place is pre-tagged with its grid cell, district and state, then sharded by its first two letters. Typing loads one shard,
  usually tens of KB.
- Attribution text on the About page: "Place names: GeoNames (geonames.org), CC BY 4.0." Plus the
  IMD citation (Pai et al. 2014) and the boundary source.

## Phases (orchestrated with subagents)

1. **Data:** the download runs in the background (~3 GB). Meanwhile a subagent writes and tests the builders on 2 sample years.
2. **Regions and places:** a subagent builds region weights and the place index once the boundary source is fixed.
3. **Frontend:** starts when you send references. It's built against the sample shards so it doesn't wait for the full build.
4. **Verify:** a separate subagent, without the builders' context, checks the numbers and the speed.
5. **Deploy:** you create the free hosting account; I prepare the one-command deploy.

## Status (12 Dec 2026)

- **Data:** all 125 years downloaded (3.18 GB, every file verified). The full shard build takes 52 s and makes
  6,594 files, 217 MB (`data/v2025/`). A location's file averages 22.5 KB. `pipeline/verify.py` passes every check.
  - Our 1971–2020 all-India June–September mean is 858.9 mm, against IMD's official long-period average of 868.6 mm.
    The drought and excess years line up.
- **Frontend:** `web/` (Svelte), 46 KB of JS gzipped. Type check, 55 tests and the build all pass.
  - Checked in the browser at desktop, 1280 px and phone widths.
  - A full 125-year location history fetches, unpacks and sums in about 3 ms (local server, so no real network delay).
- **Phase 2 (regions and places), done:**
  - 36 states and 735 districts, each with a 125-year daily average (`pipeline/build_regions.py`).
  - 548,893 searchable places (`pipeline/build_places.py`).
  - `data/v2025` now has 11,775 files (281 MB). `verify.py` passes every check.
  - Rebuild order: `build_shards.py` → `build_regions.py` → `build_places.py` → `verify.py`.
  - Region selection (`?region=district:MH-pune`), District → State → All-India cards, region highlighting on the map, combined search.
  - A searched place keeps its own district (`&dist=`). The grid cell's majority district can differ: Mumbai's cell is mostly Raigad.
  - Island districts and states (Andaman & Nicobar, Lakshadweep) have no IMD cells, and the app says so.
  - The source's placeholder district for Gilgit-Baltistan and Aksai Chin is never shown, and its cells count toward Ladakh.
- **Data facts users should know (now on the About page):**
  - IMD dates each day by the 24 h ending 08:30 IST. Mumbai's 26 Jul 2005 deluge shows under **27 Jul** (423–733 mm in the Mumbai cells).
  - The grid smooths narrow wet strips, so Kerala's 1971–2020 mean annual is 2,445 mm in this data, against about 3,000 mm in station-based figures.
- **Guided tour (13 Dec 2026, live):**
  - 10 steps covering welcome, search, date, the day at a glance, week strip, place card, zoom-out cards, save, more views, and good to know.
  - Auto-starts on a first visit without URL params. A shared link shows a "New here?" prompt instead. Replay with the "?" button or from About.
  - Lazy-loaded (3.3 KB). Files: `web/src/components/Tour.svelte`, `web/src/lib/tour.ts`, `web/src/lib/tour-start.ts`.
- **GitHub (14 Dec 2026):** https://github.com/yashas1519-pixel/india-rainfall (public, MIT for code).
  The built data is the `data-v2025` release asset (`data-v2025.zip`, 250 MB, SHA-256 `c332b2f2…b750e`).
  `raw/`, `external/`, `data/`, `site/` and `pipeline/out/` are git-ignored. `pipeline/download_external.py` re-fetches the boundaries and GeoNames.
- **Deployable folder:** `site/` (rebuild with `npm --prefix web run site`).
- **Live, 12 Dec 2026:** https://india-rainfall.india-rainfall-web.workers.dev (Cloudflare Workers Static Assets, free plan).
  - **Redeploy:** `npm --prefix web run deploy` builds the app, assembles `site/` and uploads only the changed files (a code-only change takes ~2 s).
  - **Cache:** app files are cached for 1 year (hashed names), data for 7 days, `index.html` never. Set in `web/public/_headers`.
  - **Measured from India:** served via Cloudflare's Singapore edge. An edge-cached data file takes ~80–90 ms, the first request of a file at an edge 200–400 ms, a browser-cached repeat ~1–6 ms. The in-browser maths takes ~1–3 ms.
  - Right after a big upload, a few files can 404 for a minute or two while Cloudflare propagates them.
  - **Login:** Wrangler is logged in to your Cloudflare account via OAuth. `npx --prefix web wrangler logout` revokes it.
- **Run locally:** `npm --prefix web run dev`, then open http://localhost:5173.

## Open items

- ~~Frontend references~~: received (see Frontend design).
- ~~Hosting choice~~: Cloudflare Workers Static Assets; GitHub Pages as fallback.
- ~~IMD download~~: done.
- Point accuracy: a place maps to its nearest ~27 km cell. Near the Western Ghats rainfall changes sharply, so the cell
  for Pune (18.50N 73.75E) leans toward the wetter ghats. One option is blending the 4 surrounding cells for a typed or clicked place.
- District set: decide between bharatlas 2026 and geoBoundaries 2021 after checking (needs OK to download, ~50–120 MB).
- India outline: SoI-conformant outline source, to confirm before the public launch.
- Scene photos: pick 5 free-licence photos (needs your OK on each).
- Disk space: about 13 GB free. Raw data 3.2 GB plus shards ~0.4 GB plus boundaries fits, but keep an eye on it.

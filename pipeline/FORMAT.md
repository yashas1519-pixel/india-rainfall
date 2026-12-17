# Data shard format (contract between the Python build and the frontend)

Root on disk: `Rain/data/v2025/`. Served at URL path `/data/v2025/`.
If the data layout changes in an incompatible way, bump the folder name. Never change files in place.

## Conventions

- Every `.bin` file is a **gzip-compressed, little-endian typed array with no header**.
  Browser decode:
  ```js
  const res = await fetch(url);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const a = new Uint16Array(buf);   // or Int16Array / Float32Array as stated per file
  ```
  (If a host also adds HTTP `Content-Encoding: gzip`, the browser strips that transport layer and our own gzip is still inside, so this code works either way.)
- **Day index** `d` = days since 1901-01-01 (`d = 0` is 1 Jan 1901). `N_DAYS = 45656` (through 31 Dec 2025).
- **Grid:** `row` = latitude index, 0 = 6.50°N, step 0.25°, 129 rows (to 38.50°N).
  `col` = longitude index, 0 = 66.50°E, step 0.25°, 135 cols (to 100.00°E).
- **Land cells:** grid points with data (`RAINFALL != -999`) in **row-major order** (row ascending, then col ascending).
  `cellId` = position in that order, 0 … `n_cells - 1` (4,964 cells).
- **uint16 rainfall encoding:** `65535` = missing/no data. Otherwise `mm = value × scale`, where scale is stated per file.
  Daily values use 0.1 mm (`round(mm × 10)`, clipped to 65534). Monthly and annual totals use whole mm.

## Files

| Path | Type | Shape / content |
|---|---|---|
| `meta.json` | JSON | See below |
| `grid.bin` | Int16 | `[129 × 135]` at index `row × 135 + col` → `cellId`, or `-1` if no data there |
| `cells/{lat}_{lon}.bin` | Uint16 | `[N_DAYS]` daily rainfall for one cell, 0.1 mm. `{lat}`/`{lon}` = the cell's centre with 2 decimals, e.g. `cells/18.50_73.75.bin` |
| `regions/india.bin` | Uint16 | `[N_DAYS]` all-India daily mean, 0.1 mm. Average of all land cells weighted by cos(latitude) (cell area), ignoring missing cells |
| `maps/daily/{YYYY}-{MM}.bin` | Uint16 | `[days_in_month × n_cells]` day-major (all cells for day 1, then day 2, …), 0.1 mm |
| `maps/monthly/{YYYY}.bin` | Uint16 | `[12 × n_cells]` month-major monthly totals, **whole mm** |
| `maps/annual.bin` | Uint16 | `[n_years × n_cells]` year-major (from `first_year`) annual totals, **whole mm** |
| `maps/normals.bin` | Float32 | `[12 × n_cells]` month-major **mean monthly total (mm)** over the normal period (1971–2020) |
| `maps/rainy_days.bin` | Uint16 | `[n_years × n_cells]` year-major **rainy days** per cell: days with a raw value ≥ 2.5 mm (whole days); `65535` if any day of that year is missing for the cell. Only when `meta.has_rainy_days` |

`maps/daily/…` and `maps/monthly/…` files exist only for years listed in `meta.years_present`. `cells/`, `regions/` and
`annual.bin` always span all years and use `65535` for absent ones.
A monthly or annual total is `65535` (missing) if any day in that period is missing for that cell.
Normals use only complete years within the normal period. `meta.normal_years_used` lists which years were used.

### `meta.json`

```json
{
  "version": "v2025",
  "start": "1901-01-01",
  "end": "2025-12-31",
  "n_days": 45656,
  "first_year": 1901,
  "last_year": 2025,
  "grid": { "lat0": 6.5, "lon0": 66.5, "step": 0.25, "nlat": 129, "nlon": 135 },
  "n_cells": 4964,
  "daily_scale": 0.1,
  "missing": 65535,
  "years_present": [1901, 1902, "..."],
  "years_partial": { "2025": 334 },
  "normal_period": [1971, 2020],
  "normal_years_used": [1971, "..."],
  "has_regions": false,
  "has_places": false,
  "has_rainy_days": false,
  "built_at": "2026-12-12T18:00:00Z",
  "source": "India Meteorological Department (IMD) Pune, 0.25° daily gridded rainfall",
  "citation": "Pai D.S. et al. (2014), MAUSAM 65(1), 1–18"
}
```
`years_partial` maps a year to the number of days present (the rest are missing). It's empty if every year is complete.

## Phase 2: regions and places (the frontend must still work when these flags are false)

Sources (in `Rain/external/`, built by `pipeline/build_regions.py` and `pipeline/build_places.py`):
- **States:** geoBoundaries gbOpen IND ADM1, 36 units (DataMeet, CC BY 2.5 IN), `IND-ADM1_simplified.geojson`.
- **Districts:** geoBoundaries gbOpen IND ADM2, 735 units, 2021 (Pathways Data / LGD, **ODbL 1.0**), `IND-ADM2.geojson` (full resolution).
- **Places:** GeoNames India dump `IN.txt` (CC BY 4.0).

**No boundary geometry is shipped to the browser.** The map highlights a region by its own grid cells, so the
only map shape is IMD's grid, which avoids drawing India's outer border from non-Survey of India data.

### Regions (`meta.has_regions = true`)

`regions/index.json`:
```json
{
  "states":    [ { "code": "MH", "name": "Maharashtra", "center": [lon, lat], "bbox": [minLon, minLat, maxLon, maxLat], "cells": 512 } ],
  "districts": [ { "code": "MH-pune", "name": "Pune", "state": 20, "center": [lon, lat], "bbox": [...], "cells": 28 } ],
  "attribution": "…"
}
```
- **Order:** `states` are sorted by name. `districts` are sorted by (state name, district name). Array positions are the
  `stateIdx` / `districtIdx` used everywhere else.
- **State code:** `shapeISO` without the `IN-` prefix (e.g. `MH`). If that's empty, use an uppercase slug of the name.
- **District code:** `{stateCode}-{slug(name)}`, where slug = lowercase ASCII with runs of non-alphanumerics turned into `-`. Unique; there are 7 duplicate
  district names across states.
- **District `state`:** the index of the ADM1 polygon the district overlaps most.
- **`center`:** a representative point inside the polygon (shapely `representative_point`), rounded to 4 decimals.
- **`cells`:** the number of land cells with a non-zero weight. **`0` means no IMD data covers it** (e.g. island districts). Then there is no `.bin` file, and the UI says so.

`regions/state/{code}.bin`, `regions/district/{code}.bin`: Uint16 `[N_DAYS]`, 0.1 mm, same encoding as `india.bin`.
- **Area-weighted mean** over overlapping land cells. Weight = area of (cell square ∩ polygon) in deg² × cos(cell latitude).
- **Missing days:** a value is missing (`65535`) only if every contributing cell is missing that day. Otherwise the weights are renormalised over the cells present.
- **States** use the sum of their districts' weights, so a state is exactly the union of its districts and the two always nest.

`regions/rainy_days.bin` (only when `meta.has_rainy_days`): Uint16 `[n_units × n_years]` unit-major, **tenths of a day**.
- Units: `0` = All India, then `1 + stateIdx`, then `1 + n_states + districtIdx`.
- Value: the weighted mean of `maps/rainy_days.bin` over the unit's cells with a complete year, using the same weights as
  the rainfall series (All India: cos(latitude); a state is the sum of its districts).
- `65535` if those cells carry less than 90% of the unit's weight, or the unit has no cells. In v2025 that means
  Andaman & Nicobar and Lakshadweep, plus Gujarat and 6 Saurashtra districts in 2023 (79 cells miss one day).

`regions/cell_region.bin`: Int16 `[n_cells × 2]`, cell-major (`[c0.state, c0.district, c1.state, c1.district, …]`).
- Each cell gets the district covering the largest share of it, plus that district's state.
- `-1` means no polygon touches the cell.
- Used for the District / State cards of a selected cell, and for highlighting a region's cells on the map.

### Places (`meta.has_places = true`)

GeoNames feature class `P`. Included codes:
- `PPL`, `PPLA`, `PPLA2`, `PPLA3`, `PPLA4`, `PPLC`, `PPLX`, `PPLL`, `PPLF`, `PPLR`, `PPLS`.
- Abandoned (`PPLQ`), historical (`PPLH`) and destroyed (`PPLW`) places are excluded.

A place is included only if it maps to a land cell by the nearest-cell rule below.

**Entry:** a JSON array `[name, lat, lon, cellId, stateIdx, districtIdx, population, kind, alts?]`.
- `name`: the GeoNames `name` (UTF-8, for display). `lat`/`lon` are rounded to 4 decimals.
- `stateIdx` / `districtIdx` index into `regions/index.json`, found by point-in-polygon on the full ADM2 polygons.
  If the point is outside every polygon, use the nearest district within 0.05°; otherwise `-1`.
- `kind`:
  - `0` = city/town: `PPLC`, `PPLA`–`PPLA4`, or population ≥ 1,000.
  - `1` = village: other `PPL`, `PPLF`, `PPLR`, `PPLS`, `PPLL`.
  - `2` = locality/neighbourhood: `PPLX`.
- `alts` (optional, kind 0 only): up to 6 distinct ASCII alternate names, e.g. `["Poona"]` or `["Bombay"]`.
  Skip codes, airport codes, URLs and names identical to `name`.

**Normalisation:** `norm(s)` = NFKD, drop accents, lowercase, keep only `[a-z0-9]`.

**Files:**
- `places/top.json`: `{ "entries": [...] }` holding every kind-0 entry, sorted by population (largest first). The
  search loads it as soon as it opens and matches every query against it in memory (prefix of `norm` of any word, of the whole name, or of an alt).
- `places/p/{key}.json`: `{ "entries": [...] }` holding every included place (all kinds) whose `norm(name)` or `norm(alt)` starts with `key`.
  - Keys are **3 characters** (pad with `_` if the normalised name is shorter).
  - A key whose file would exceed 2,500 entries is split into 4-character keys instead, so keys are prefix-free.
  - Entries are sorted kind 0 first (by population, largest first), then by name.
- `places/keys.json`: `{ "keys": ["aba", "abd", …, "rama", "ramb", …] }` listing every `p/` file.
  - For a query, the frontend loads the key `k` with `norm(query).startsWith(k)`.
  - If the query is shorter than the key it needs, show `top.json` matches plus a "keep typing" hint.

Attribution, shown on the About page:
- "Place names: GeoNames (geonames.org), CC BY 4.0."
- "District boundaries: geoBoundaries gbOpen IND ADM2, from Pathways Data Pvt. Ltd. and the Local Government Directory, ODbL 1.0.
  State boundaries: DataMeet via geoBoundaries, CC BY 2.5 IN. District and state rainfall averages are a database
  derived from ODbL data and are published under ODbL 1.0."

## Domain rules the frontend uses (IMD definitions)

- **Rainy day:** ≥ 2.5 mm. `maps/rainy_days.bin` applies this to the raw (unrounded) values. The browser's own counts from
  0.1 mm shards (e.g. a month's rainy days) use `value >= 25`, which also counts raw 2.45–2.49 mm days, so they can be a
  day or two higher.
- **Daily intensity:**

  | mm | Category |
  |---|---|
  | 0 | no rain |
  | 0.1–2.4 | very light |
  | 2.5–15.5 | light |
  | 15.6–64.4 | moderate |
  | 64.5–115.5 | heavy |
  | 115.6–204.4 | very heavy |
  | ≥ 204.5 | extremely heavy |

- **Departure from normal:** `(actual − normal) / normal × 100`.

  | Departure | Category |
  |---|---|
  | ≥ +60% | large excess |
  | +20 to +59% | excess |
  | −19 to +19% | normal |
  | −20 to −59% | deficient |
  | −60 to −99% | large deficient |
  | −100% | no rain |

- **Location to cell:** `row = round((lat − 6.5) / 0.25)`, `col = round((lon − 66.5) / 0.25)`.
  If `grid` is `-1` there (sea or outside India), pick the nearest land cell within 3 cells (0.75°) by great-circle distance. If there's none, the location is outside the data area.
- Each value is the **average over a ~27 km grid cell**, not a single rain-gauge reading.

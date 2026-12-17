"""Check the built shards against the raw NetCDF files and pipeline/FORMAT.md.

Usage:
    python3 -I pipeline/verify.py [--raw raw] [--data data/v2025] [--seed 0]

Exits 0 if every check passes, 1 otherwise. Relative paths are taken from the project root.
"""
import argparse
import calendar
import datetime as dt
import gzip
import json
import re
import sys
import time
import unicodedata
from pathlib import Path

import numpy as np
from scipy.io import netcdf_file

ROOT = Path(__file__).resolve().parent.parent
MAX_SHARD = 2500
START = dt.date(1901, 1, 1)
N_DAYS = 45656
NLAT, NLON, LAT0, LON0, STEP = 129, 135, 6.5, 66.5, 0.25
MISSING = 65535

failures = []


def check(name, ok, detail=""):
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f": {detail}" if detail else ""), flush=True)
    if not ok:
        failures.append(name)


def load(path, dtype):
    return np.frombuffer(gzip.decompress(Path(path).read_bytes()), dtype=dtype)


def day_index(y, m=1, d=1):
    return (dt.date(y, m, d) - START).days


def month_range(y, m):
    d0 = day_index(y, m)
    return d0, calendar.monthrange(y, m)[1]


def cell_name(row, col):
    return f"{LAT0 + row * STEP:.2f}_{LON0 + col * STEP:.2f}.bin"


def read_raw(path):
    """(day index -> time index dict, rain float32 [days, NLAT, NLON])."""
    with netcdf_file(path, "r", mmap=False) as f:
        days = np.rint(f.variables["TIME"].data).astype(int) - 1
        rain = np.asarray(f.variables["RAINFALL"].data, dtype="f4")
    return {int(d): i for i, d in enumerate(days)}, rain


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def verify_regions(data, meta, cells, land, rng):
    """Phase 2: regions/ (district and state series, index.json, cell_region.bin)."""
    n_cells = len(land)
    index_path = data / "regions" / "index.json"
    if not meta.get("has_regions"):
        check("g0 regions absent when has_regions is false", not index_path.exists(),
              "regions/index.json exists but meta.has_regions is false")
        return None
    idx = json.loads(index_path.read_text())
    states, districts = idx["states"], idx["districts"]
    check("g1 states sorted by name, districts by (state name, name)",
          [s["name"].casefold() for s in states] == sorted(s["name"].casefold() for s in states)
          and [(states[d["state"]]["name"].casefold(), d["name"].casefold()) for d in districts]
          == sorted((states[d["state"]]["name"].casefold(), d["name"].casefold()) for d in districts))
    codes_s, codes_d = [s["code"] for s in states], [d["code"] for d in districts]
    check("g2 region codes unique; district code = {state code}-{slug}",
          len(set(codes_s)) == len(codes_s) and len(set(codes_d)) == len(codes_d)
          and all(re.fullmatch(re.escape(states[d["state"]]["code"]) + r"-[a-z0-9]+(-[a-z0-9]+)*(-\d+)?", d["code"])
                  for d in districts))
    check("g3 index entries have the documented fields",
          all(set(s) == {"code", "name", "center", "bbox", "cells"} for s in states)
          and all(set(d) == {"code", "name", "state", "center", "bbox", "cells"} for d in districts)
          and all(0 <= d["state"] < len(states) for d in districts) and "attribution" in idx)
    # weights table
    w = {}
    csv_path = ROOT / "pipeline" / "out" / "region_weights.csv"
    for line in csv_path.read_text().splitlines()[1:]:
        code, c, wt = line.split(",")
        w.setdefault(code, {})[int(c)] = float(wt)
    check("g4 every district with cells > 0 has positive weights, others have none",
          all((len(w.get(d["code"], {})) == d["cells"]) and all(x > 0 for x in w.get(d["code"], {}).values())
              for d in districts) and set(w) <= set(codes_d))
    state_w = {}
    for d in districts:
        for c, x in w.get(d["code"], {}).items():
            state_w.setdefault(codes_s[d["state"]], {}).setdefault(c, 0.0)
            state_w[codes_s[d["state"]]][c] += x
    check("g5 state cells = union of its districts' cells",
          all(len(state_w.get(s["code"], {})) == s["cells"] for s in states))
    # files
    for kind, items in (("state", states), ("district", districts)):
        want = {f"{r['code']}.bin" for r in items if r["cells"] > 0}
        got = {p.name for p in (data / "regions" / kind).iterdir()}
        check(f"g6 regions/{kind}/ has exactly the .bin files of regions with cells > 0", want == got,
              f"{len(got)} files, expected {len(want)}")
    # series vs recomputed weighted mean: 30 random days x 10 districts (+ 5 states)
    picks = [("district", d["code"], w[d["code"]]) for d in rng.choice([d for d in districts if d["cells"]], 10,
                                                                       replace=False)]
    picks += [("state", s["code"], state_w[s["code"]]) for s in rng.choice([s for s in states if s["cells"]], 5,
                                                                          replace=False)]
    days = rng.integers(0, N_DAYS, 30)
    bad = 0
    for kind, code, weights in picks:
        series = load(data / "regions" / kind / f"{code}.bin", "<u2")
        ids = np.array(list(weights))
        wt = np.array([weights[c] for c in ids])
        for d in days:
            v = cells[ids, d].astype(float)
            ok = v != MISSING
            exp = MISSING if not ok.any() else (wt[ok] * v[ok]).sum() / wt[ok].sum()
            got = int(series[d])
            bad += (got != MISSING) if exp == MISSING else (got == MISSING or abs(got - exp) > 1.001)
    check("g7 region series = weighted mean over present cells (+-0.1 mm)", bad == 0,
          f"{len(picks)} regions x {len(days)} days, {bad} bad")
    # cell_region
    cr = load(data / "regions" / "cell_region.bin", "<i2")
    check("g8 cell_region size", cr.size == 2 * n_cells)
    cr = cr.reshape(-1, 2)
    d_state = np.array([d["state"] for d in districts])
    has = cr[:, 1] >= 0
    check("g9 cell_region indices in range and consistent",
          bool((cr[:, 0] >= -1).all() and (cr[:, 0] < len(states)).all() and (cr[:, 1] < len(districts)).all()
               and (cr[~has] == -1).all() and (cr[has, 0] == d_state[cr[has, 1]]).all()),
          f"{int((~has).sum())} cells without region")
    # independent geometry check of the weights for a few districts
    try:
        import shapely
        from shapely.geometry import shape
        ids_json = json.loads((csv_path.parent / "district_ids.json").read_text())
        feats = {f["properties"]["shapeID"]: f for f in json.loads(
            (ROOT / "external" / "geoboundaries" / "IND-ADM2.geojson").read_text())["features"]}
        bad = 0
        for di in rng.choice([i for i, d in enumerate(districts) if d["cells"]], 5, replace=False):
            g = shapely.make_valid(shape(feats[ids_json[di]]["geometry"]))
            for c, x in w[districts[di]["code"]].items():
                row, col = divmod(int(land[c]), NLON)
                lat, lon = LAT0 + row * STEP, LON0 + col * STEP
                box = shapely.box(lon - .125, lat - .125, lon + .125, lat + .125)
                bad += abs(box.intersection(g).area * np.cos(np.radians(lat)) - x) > 1e-6
        check("g10 weights re-derived from geometry for 5 districts", bad == 0, f"{bad} cells differ")
    except (ImportError, FileNotFoundError) as exc:
        print(f"[SKIP] g10 geometry re-derivation: {exc}")
    return idx


def verify_places(data, meta, idx, land, grid, rng):
    """Phase 2: places/ (top.json, p/{key}.json, keys.json)."""
    places = data / "places"
    if not meta.get("has_places"):
        check("h0 places absent when has_places is false", not places.exists(), "places/ exists but flag is false")
        return
    if idx is None:
        check("h0 places need regions", False, "meta.has_places without meta.has_regions")
        return
    n_cells, states, districts = len(land), idx["states"], idx["districts"]
    keys = json.loads((places / "keys.json").read_text())["keys"]
    files = {p.name[:-5] for p in (places / "p").iterdir()}
    check("h1 keys.json sorted, unique, and matches files in places/p", keys == sorted(set(keys)) and set(keys) == files,
          f"{len(keys)} keys, {len(files)} files")
    check("h2 keys are prefix-free, 3 or 4 chars of [a-z0-9_]",
          all(not b.startswith(a) for a, b in zip(keys, keys[1:])) and all(re.fullmatch(r"[a-z0-9_]{3,4}", k) for k in keys))
    bad_entry = bad_key = bad_sort = too_big = n_entries = 0
    seen = set()
    for k in keys:
        ents = json.loads((places / "p" / f"{k}.json").read_text())["entries"]
        n_entries += len(ents)
        too_big += len(ents) > MAX_SHARD and len(k) == 3
        order = [(0, -e[6], e[0]) if e[7] == 0 else (1, 0, e[0]) for e in ents]
        bad_sort += order != sorted(order)
        for e in ents:
            ok = (len(e) in (8, 9) and isinstance(e[0], str) and 6 <= e[1] <= 39 and 66 <= e[2] <= 101
                  and 0 <= e[3] < n_cells and -1 <= e[4] < len(states) and -1 <= e[5] < len(districts)
                  and (e[5] < 0 and e[4] < 0 or e[5] >= 0 and e[4] == districts[e[5]]["state"])
                  and e[6] >= 0 and e[7] in (0, 1, 2) and (len(e) == 8 or (e[7] == 0 and 1 <= len(e[8]) <= 6)))
            bad_entry += not ok
            names = [norm(e[0])] + [norm(a) for a in (e[8] if len(e) == 9 else [])]
            bad_key += not any(n[:len(k)].ljust(len(k), "_") == k for n in names)
            if e[7] == 0:
                seen.add((e[0], e[1], e[2]))
    check("h3 every entry is well formed (indices, cellId, kind, alts)", bad_entry == 0, f"{n_entries} entries, {bad_entry} bad")
    check("h4 every entry's name or alt matches its shard key", bad_key == 0, f"{bad_key} bad")
    check("h5 shards sorted (kind 0 by population, then by name); 3-char keys <= 2,500 entries",
          bad_sort == 0 and too_big == 0, f"{bad_sort} unsorted, {too_big} oversized")
    top = json.loads((places / "top.json").read_text())["entries"]
    check("h6 top.json = kind-0 entries by population; all of them are in a shard",
          all(e[7] == 0 for e in top) and [e[6] for e in top] == sorted((e[6] for e in top), reverse=True)
          and {(e[0], e[1], e[2]) for e in top} == seen, f"{len(top)} entries")
    # cell mapping rule on a sample
    bad = 0
    for e in [top[i] for i in rng.integers(0, len(top), 2000)]:
        r0, c0 = int(np.floor((e[1] - LAT0) / STEP + .5)), int(np.floor((e[2] - LON0) / STEP + .5))
        rr, cc = divmod(int(land[e[3]]), NLON)
        direct = grid[r0 * NLON + c0] if 0 <= r0 < NLAT and 0 <= c0 < NLON else -1
        bad += (direct >= 0 and direct != e[3]) or (direct < 0 and (abs(rr - r0) > 3 or abs(cc - c0) > 3))
    check("h7 cellId follows the location-to-cell rule for 2,000 sampled towns", bad == 0, f"{bad} bad")

    def find(query, name):
        n = norm(query)
        k = next((k for k in keys if n.startswith(k)), None)
        if k is None:
            return None, None
        return [e for e in json.loads((places / "p" / f"{k}.json").read_text())["entries"] if e[0] == name], k

    expected = {  # (query, GeoNames name) -> (state name, acceptable district names)
        ("Pune", "Pune"): ("Maharashtra", {"Pune"}),
        ("Mumbai", "Mumbai"): ("Maharashtra", {"Mumbai", "Mumbai Suburban"}),
        ("New Delhi", "New Delhi"): ("Delhi", {"New Delhi"}),
        ("Delhi", "Delhi"): ("Delhi", {"Central", "New Delhi", "North", "East", "North East", "Shahdara"}),
        ("Kolkata", "Kolkata"): ("West Bengal", {"Kolkata"}),
        ("Chennai", "Chennai"): ("Tamil Nadu", {"Chennai"}),
        ("Bengaluru", "Bengaluru"): ("Karnataka", {"Bangalore", "Bengaluru Urban", "Bangalore Urban", "Bengaluru"}),
    }
    for (query, name), (state, dnames) in expected.items():
        hit, k = find(query, name)
        in_top = any(e[0] == name and e[7] == 0 for e in top)
        e = hit[0] if hit else None
        ok = bool(e) and in_top and states[e[4]]["name"] == state and districts[e[5]]["name"] in dnames
        check(f"h8 {name}: in shard {k!r} and top.json, state/district sensible", ok,
              f"{states[e[4]]['name']} / {districts[e[5]]['name']}" if e else "not found")
    for alt, name in (("Poona", "Pune"), ("Bombay", "Mumbai")):
        hit, k = find(alt, name)
        ok = bool(hit) and any(alt in (e[8] if len(e) == 9 else []) for e in hit)
        check(f"h9 '{alt}' resolves to {name} via alts (shard {k!r})", ok)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default="raw")
    ap.add_argument("--data", default="data/v2025")
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()
    raw_dir, data = ROOT / args.raw, ROOT / args.data
    rng = np.random.default_rng(args.seed)
    t0 = time.time()

    meta = json.loads((data / "meta.json").read_text())
    raw_years = sorted(int(p.name[8:12]) for p in raw_dir.glob("RF25_ind*_rfp25.nc"))
    years = meta["years_present"]
    first, last = meta["first_year"], meta["last_year"]
    n_years = last - first + 1
    n_cells = meta["n_cells"]

    # --- grid.bin and cells/ (b) ---
    grid = load(data / "grid.bin", "<i2")
    land = np.flatnonzero(grid >= 0)
    check("b1 grid.bin size", grid.size == NLAT * NLON, f"{grid.size}")
    check("b2 n_cells matches grid.bin", len(land) == n_cells, f"{len(land)} vs meta {n_cells}")
    check("b3 cellIds are row-major 0..n-1", np.array_equal(grid[land], np.arange(len(land))))
    names = {cell_name(*divmod(int(g), NLON)) for g in land}
    on_disk = {p.name for p in (data / "cells").iterdir()}
    check("b4 cells/ has exactly the land cells' files", names == on_disk,
          f"{len(on_disk)} files, missing {len(names - on_disk)}, extra {len(on_disk - names)}")
    cells = np.empty((len(land), N_DAYS), np.uint16)  # 450 MB when all years are present
    bad_len = 0
    for i, g in enumerate(land):
        a = load(data / "cells" / cell_name(*divmod(int(g), NLON)), "<u2")
        if a.size != N_DAYS:
            bad_len += 1
            continue
        cells[i] = a
    check("b5 every cell file has N_DAYS values", bad_len == 0, f"{bad_len} wrong")
    print(f"   loaded cell files ({time.time() - t0:.0f}s)", flush=True)

    # --- one pass over the raw years: (a) random cell/day pairs, (e) random all-India days, land mask ---
    pairs = [(int(d), int(rng.integers(len(land)))) for d in rng.integers(0, N_DAYS, 3000)]
    all_days = [int(d) for d in rng.integers(0, N_DAYS, 50)]
    year_of = lambda d: (START + dt.timedelta(days=d)).year
    w = np.cos(np.radians(LAT0 + (land // NLON) * STEP))
    india = load(data / "regions" / "india.bin", "<u2")
    mask_union = np.zeros(NLAT * NLON, bool)
    raw_partial = {}
    a_err = a_missing_bad = a_n = e_err = e_n = e_bad_absent = 0
    # (i) rainy days: every cell and year, recounted from the raw values (>= 2.5 mm; 65535 if any day is missing)
    rainy = load(data / "maps" / "rainy_days.bin", "<u2") if meta.get("has_rainy_days") else None
    rainy_ok_size = rainy is not None and rainy.size == n_years * n_cells
    if rainy_ok_size:
        rainy = rainy.reshape(n_years, n_cells)
    i_bad = 0
    for y in raw_years:
        tindex, rain = read_raw(raw_dir / f"RF25_ind{y}_rfp25.nc")
        flat = rain.reshape(len(tindex), -1)
        valid = flat >= 0
        mask_union |= valid.any(axis=0)
        ndays = int(valid.any(axis=1).sum())
        if ndays < day_index(y + 1) - day_index(y):
            raw_partial[y] = ndays
        if rainy_ok_size and first <= y <= last:
            lv = flat[:, land]
            gap = ~(lv >= 0)
            short = len(tindex) < day_index(y + 1) - day_index(y)
            want = np.where(gap.any(axis=0) | short, MISSING, ((lv >= 2.5) & ~gap).sum(axis=0))
            i_bad += int((rainy[y - first] != want).sum())
        for d, ci in pairs:
            if year_of(d) != y:
                continue
            a_n += 1
            t = tindex.get(d)
            raw = flat[t, land[ci]] if t is not None else -999
            got = int(cells[ci, d])
            if raw < 0:
                a_missing_bad += got != MISSING
            elif got == MISSING or abs(got / 10 - raw) > 0.0501:
                a_err += 1
        for d in all_days:
            if year_of(d) != y:
                continue
            e_n += 1
            t = tindex.get(d)
            v = flat[t, land] if t is not None else np.full(len(land), -999.0)
            ok = v >= 0
            if not ok.any():
                e_bad_absent += india[d] != MISSING
            else:
                mean = (w[ok] * v[ok]).sum() / w[ok].sum()
                e_err += india[d] == MISSING or abs(india[d] / 10 - mean) > 0.1001
    # pairs/days that fall in years with no raw file must be exactly 65535
    absent_pairs = [(d, ci) for d, ci in pairs if year_of(d) not in raw_years]
    a_n += len(absent_pairs)
    a_missing_bad += sum(int(cells[ci, d]) != MISSING for d, ci in absent_pairs)
    absent_days = [d for d in all_days if year_of(d) not in raw_years]
    e_n += len(absent_days)
    e_bad_absent += sum(int(india[d]) != MISSING for d in absent_days)
    print(f"   scanned raw years ({time.time() - t0:.0f}s)", flush=True)
    check("a random (cell, day) values match raw within 0.05 mm", a_err == 0 and a_missing_bad == 0,
          f"{a_n} pairs, {a_err} value errors, {a_missing_bad} missing-value errors")
    check("e india.bin matches cos(lat)-weighted mean (+-0.1 mm)", e_err == 0 and e_bad_absent == 0,
          f"{e_n} days, {e_err} errors, {e_bad_absent} wrong missing flags")

    if meta.get("has_rainy_days"):
        absent_rows = [y - first for y in range(first, last + 1) if y not in raw_years]
        i_bad += int((rainy[absent_rows] != MISSING).sum()) if rainy_ok_size else 0
        check("i1 maps/rainy_days.bin = days with raw >= 2.5 mm, every cell and year", rainy_ok_size and i_bad == 0,
              f"{i_bad} wrong (cell, year) counts" if rainy_ok_size else "wrong size")
        reg = load(data / "regions" / "rainy_days.bin", "<u2")
        if rainy_ok_size and reg.size % n_years == 0:
            reg = reg.reshape(-1, n_years)
            ok = rainy != MISSING
            num = (np.where(ok, rainy, 0) * w).sum(axis=1)
            den = (ok * w).sum(axis=1)
            want = np.where(den / w.sum() >= 0.9, np.rint(num / np.maximum(den, 1e-12) * 10), MISSING)
            check("i2 regions/rainy_days.bin All India = cos(lat)-weighted mean of cell counts (tenths)",
                  np.array_equal(reg[0], want), f"{int((reg[0] != want).sum())} years differ")
        else:
            check("i2 regions/rainy_days.bin size", False, f"{reg.size} values")

    # --- daily maps (c) ---
    daily_dir = data / "maps" / "daily"
    expect_daily = {f"{y}-{m:02d}.bin" for y in years for m in range(1, 13)}
    got_daily = {p.name for p in daily_dir.iterdir()}
    check("c1 maps/daily has exactly years_present x 12 files", got_daily == expect_daily,
          f"{len(got_daily)} files, expected {len(expect_daily)}")
    bad = 0
    for name in rng.choice(sorted(expect_daily), min(40, len(expect_daily)), replace=False):
        y, m = int(name[:4]), int(name[5:7])
        d0, n = month_range(y, m)
        arr = load(daily_dir / name, "<u2")
        if arr.size != n * n_cells:
            bad += 1
            continue
        arr = arr.reshape(n, n_cells)
        ci = rng.integers(0, n_cells, 50)
        bad += int(not np.array_equal(arr[:, ci], cells[ci, d0:d0 + n].T))
    check("c2 sampled daily maps agree with cell files", bad == 0, f"{bad} bad files")

    # --- monthly, annual, normals (d) ---
    expect_monthly = {f"{y}.bin" for y in years}
    check("d1 maps/monthly has exactly years_present files",
          {p.name for p in (data / "maps" / "monthly").iterdir()} == expect_monthly)
    monthly = np.full((n_years, 12, n_cells), MISSING, np.uint16)
    for y in years:
        monthly[y - first] = load(data / "maps" / "monthly" / f"{y}.bin", "<u2").reshape(12, n_cells)
    annual = load(data / "maps" / "annual.bin", "<u2")
    check("d2 annual.bin size", annual.size == n_years * n_cells)
    annual = annual.reshape(n_years, n_cells)
    # monthly vs sum of the cell files' daily values (+-1 mm)
    bad = n = 0
    for _ in range(3000):
        y, m, ci = int(rng.choice(years)), int(rng.integers(12)), int(rng.integers(n_cells))
        d0, nd = month_range(y, m + 1)
        days = cells[ci, d0:d0 + nd]
        expect = MISSING if (days == MISSING).any() else days.sum(dtype=np.int64) / 10
        got = int(monthly[y - first, m, ci])
        n += 1
        bad += (got != MISSING) if expect == MISSING else (got == MISSING or abs(got - expect) > 1)
    check("d3 monthly totals = sum of daily (+-1 mm)", bad == 0, f"{n} samples, {bad} bad")
    # annual vs sum of monthly (+-12 mm), all cells and years
    present = np.zeros(n_years, bool)
    present[[y - first for y in years]] = True
    m_ok = (monthly != MISSING).all(axis=1)
    msum = monthly.astype(np.int64).sum(axis=1)
    bad = int(np.sum(np.where(m_ok, np.abs(annual.astype(np.int64) - msum) > 12, annual != MISSING)))
    check("d4 annual = sum of monthly (+-12 mm), 65535 if any month missing or year absent", bad == 0,
          f"{bad} bad of {annual.size}")
    absent = ~present
    check("d5 absent years are 65535 in annual", bool((annual[absent] == MISSING).all()))
    # normals
    normals = load(data / "maps" / "normals.bin", "<f4")
    check("d6 normals.bin size", normals.size == 12 * n_cells)
    normals = normals.reshape(12, n_cells)
    used = meta["normal_years_used"]
    want_used = [y for y in years if meta["normal_period"][0] <= y <= meta["normal_period"][1]
                 and str(y) not in meta["years_partial"]]
    check("d7 normal_years_used = complete present years in normal period", used == want_used,
          f"{len(used)} years")
    if used:
        check("d8 normals finite", bool(np.isfinite(normals).all()))
        sel = monthly[[y - first for y in used]].astype(np.float64)
        sel[sel == MISSING] = np.nan
        with np.errstate(all="ignore"):
            recomputed = np.nanmean(sel, axis=0)
        diff = np.nanmax(np.abs(recomputed - normals))
        check("d9 normals = mean of monthly totals (+-0.6 mm rounding)", diff < 0.6, f"max diff {diff:.3f}")
    else:
        check("d8 normals all NaN when no normal-period years", bool(np.isnan(normals).all()))

    # --- meta.json (f) ---
    expected_meta = {
        "version": "v2025", "start": "1901-01-01", "end": "2025-12-31", "n_days": 45656,
        "first_year": 1901, "last_year": 2025, "n_cells": int(len(land)), "daily_scale": 0.1,
        "missing": 65535, "normal_period": [1971, 2020], "years_present": raw_years,
        "years_partial": {str(y): n for y, n in raw_partial.items()},
        "grid": {"lat0": 6.5, "lon0": 66.5, "step": 0.25, "nlat": 129, "nlon": 135},
    }
    wrong = [k for k, v in expected_meta.items() if meta.get(k) != v]
    check("f1 meta fields match FORMAT.md and the raw files", not wrong,
          "; ".join(f"{k}: {meta.get(k)} != {expected_meta[k]}" for k in wrong))
    required = set(json.loads("""["version","start","end","n_days","first_year","last_year","grid","n_cells",
        "daily_scale","missing","years_present","years_partial","normal_period","normal_years_used",
        "has_regions","has_places","built_at","source","citation"]"""))
    check("f2 meta has all required keys", required <= set(meta), f"missing {sorted(required - set(meta))}")
    check("f3 land mask = union of raw non-missing cells", np.array_equal(np.flatnonzero(mask_union), land))

    # --- phase 2: regions and places ---
    idx = verify_regions(data, meta, cells, land, rng)
    verify_places(data, meta, idx, land, grid, rng)

    print(f"\n{len(failures)} failed check(s) in {time.time() - t0:.0f}s" + (f": {failures}" if failures else ""))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

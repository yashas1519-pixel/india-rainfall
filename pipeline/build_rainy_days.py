"""Rainy days per year (IMD: a day with at least 2.5 mm), for every grid cell and every region.

Usage (from anywhere, after build_shards.py and build_regions.py):
    python3 -I pipeline/build_rainy_days.py [--raw raw] [--data data/v2025] [--weights pipeline/out/region_weights.csv]

Counts from the raw IMD NetCDF files, and takes the cell list (grid.bin), regions/index.json and the region
weights written by build_regions.py from the existing build. Writes (see pipeline/FORMAT.md):
    maps/rainy_days.bin     Uint16 [n_years x n_cells], whole days
    regions/rainy_days.bin  Uint16 [n_units x n_years], tenths of a day: India, then states, then districts
and sets meta.has_rainy_days = true.

A day counts as rainy when its raw value is >= 2.5 mm. This is IMD's rule applied to the unrounded data, not to
the 0.1 mm shards: a raw 2.46 mm is stored as 25 (2.5 mm) but is not a rainy day. On the shards about a third of
cell-years would come out 1 or more days higher.
"""
import argparse
import csv
import gzip
import json
import multiprocessing as mp
import os
from pathlib import Path

import numpy as np
from scipy.io import netcdf_file

ROOT = Path(__file__).resolve().parent.parent
MISSING = 65535
RAINY_MM = 2.5
LAT0, LON0, NLAT, NLON = 6.5, 66.5, 129, 135
LAND = None  # flat grid indices of the land cells in cellId order (set before the pool forks)
# A region's yearly average needs complete years for cells carrying at least this share of its weight.
MIN_COVERAGE = 0.9


def read_gz(path, dtype):
    return np.frombuffer(gzip.decompress(path.read_bytes()), dtype)


def write_gz(path, arr):
    tmp = path.with_name(path.name + f".tmp-{os.getpid()}")
    with gzip.open(tmp, "wb", compresslevel=9) as f:
        f.write(np.ascontiguousarray(arr).astype("<u2").tobytes())
    os.replace(tmp, path)


def count_year(args):
    """One raw year -> (year, rainy days per land cell, MISSING where any day is missing)."""
    year, path, n_days = args
    with netcdf_file(path, "r", mmap=False) as f:
        lat, lon = f.variables["LATITUDE"].data, f.variables["LONGITUDE"].data
        if lat.shape != (NLAT,) or lon.shape != (NLON,) or abs(lat[0] - LAT0) > 1e-6 or abs(lon[0] - LON0) > 1e-6:
            raise ValueError(f"{path.name}: unexpected grid")
        rain = np.asarray(f.variables["RAINFALL"].data, dtype="f4")
    if rain.shape[0] > n_days:
        raise ValueError(f"{path.name}: {rain.shape[0]} days, expected {n_days}")
    if rain.shape[0] < n_days:  # a partial year (meta.years_partial): no full-year count for any cell
        return year, np.full(len(LAND), MISSING, np.uint16)
    rain = rain.reshape(n_days, -1)[:, LAND]
    miss = ~(rain >= 0)  # -999 or NaN
    rainy = ((rain >= RAINY_MM) & ~miss).sum(axis=0)
    return year, np.where(miss.any(axis=0), MISSING, rainy).astype(np.uint16)


def cell_counts(raw, meta):
    """Rainy days per (year, cell); MISSING if the year is absent or any of its days is missing for the cell."""
    first, last = meta["first_year"], meta["last_year"]
    present = set(meta["years_present"])
    out = np.full((last - first + 1, meta["n_cells"]), MISSING, np.uint16)
    jobs = [(y, raw / f"RF25_ind{y}_rfp25.nc", 366 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 365)
            for y in range(first, last + 1) if y in present]
    with mp.get_context("fork").Pool(8) as pool:
        for y, c in pool.imap_unordered(count_year, jobs):
            out[y - first] = c
    return out


def region_weights(data, weights_csv, n_cells, cell_lat):
    """Weight matrix [1 + n_states + n_districts, n_cells]: India (cos lat), states (sum of districts), districts."""
    index = json.loads((data / "regions" / "index.json").read_text())
    states, districts = index["states"], index["districts"]
    pos = {d["code"]: k for k, d in enumerate(districts)}
    W = np.zeros((1 + len(states) + len(districts), n_cells))
    W[0] = np.cos(np.radians(cell_lat))
    base = 1 + len(states)
    with open(weights_csv, newline="") as f:
        for row in csv.DictReader(f):
            W[base + pos[row["district_code"]], int(row["cellId"])] = float(row["weight"])
    for k, d in enumerate(districts):
        W[1 + d["state"]] += W[base + k]
    return W, states, districts


def region_means(counts, W):
    """Weighted mean rainy days per (unit, year) over cells with a complete year, in tenths of a day."""
    ok = counts != MISSING
    v = np.where(ok, counts, 0).astype(np.float64)
    num = W @ v.T                       # [units, years]
    den = W @ ok.T.astype(np.float64)
    total = W.sum(axis=1, keepdims=True)
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = num / den
        cover = den / total
    good = (den > 1e-12) & (cover >= MIN_COVERAGE)
    return np.where(good, np.minimum(np.rint(mean * 10), MISSING - 1), MISSING).astype(np.uint16), cover


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw", default="raw")
    ap.add_argument("--data", default="data/v2025")
    ap.add_argument("--weights", default="pipeline/out/region_weights.csv")
    args = ap.parse_args()
    data = (ROOT / args.data).resolve()
    weights_csv = (ROOT / args.weights).resolve()
    meta = json.loads((data / "meta.json").read_text())
    n, first = meta["n_cells"], meta["first_year"]
    if not meta.get("has_regions"):
        raise SystemExit("regions are not built: run pipeline/build_regions.py first")
    if not weights_csv.exists():
        raise SystemExit(f"{weights_csv} not found: run pipeline/build_regions.py first")
    grid = read_gz(data / "grid.bin", "<i2")
    flat = np.flatnonzero(grid >= 0)
    flat = flat[np.argsort(grid[flat])]  # cellId order
    if len(flat) != n:
        raise SystemExit(f"grid.bin has {len(flat)} cells, meta says {n}")

    global LAND
    LAND = flat
    counts = cell_counts((ROOT / args.raw).resolve(), meta)
    write_gz(data / "maps" / "rainy_days.bin", counts)
    print(f"maps/rainy_days.bin: {counts.shape[0]} years x {n} cells; "
          f"{int((counts == MISSING).sum())} missing (cell, year) pairs")

    cell_lat = meta["grid"]["lat0"] + (flat // meta["grid"]["nlon"]) * meta["grid"]["step"]
    W, states, districts = region_weights(data, weights_csv, n, cell_lat)
    means, cover = region_means(counts, W)
    write_gz(data / "regions" / "rainy_days.bin", means)
    short = [(int(first + j), (["India"] + [s["name"] for s in states] + [d["name"] for d in districts])[u])
             for u, j in zip(*np.nonzero((cover < MIN_COVERAGE) & (W.sum(axis=1, keepdims=True) > 0)))]
    print(f"regions/rainy_days.bin: {means.shape[0]} units x {means.shape[1]} years; "
          f"{len(short)} unit-years below {MIN_COVERAGE:.0%} coverage left blank: {short[:12]}{' …' if len(short) > 12 else ''}")

    meta["has_rainy_days"] = True
    (data / "meta.json.tmp").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    os.replace(data / "meta.json.tmp", data / "meta.json")


if __name__ == "__main__":
    main()

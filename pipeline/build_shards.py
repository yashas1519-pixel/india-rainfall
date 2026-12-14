"""Build the data shards described in pipeline/FORMAT.md from the raw IMD NetCDF files.

Usage (from anywhere):
    python3 -I pipeline/build_shards.py [--raw raw] [--out data/v2025]

Relative paths are taken from the project root. The tree is built in a temp folder next to
--out and swapped in at the end, so a reader never sees a half-written tree. Safe to re-run:
the old tree is replaced, except for files this script doesn't produce (e.g. phase-2 regions/
and places/ files), which are carried over.
"""
import argparse
import datetime as dt
import gzip
import json
import multiprocessing as mp
import os
import shutil
import sys
import time
from pathlib import Path

import numpy as np
from scipy.io import netcdf_file

ROOT = Path(__file__).resolve().parent.parent
FIRST_YEAR, LAST_YEAR = 1901, 2025
START = dt.date(FIRST_YEAR, 1, 1)
N_DAYS = (dt.date(LAST_YEAR, 12, 31) - START).days + 1  # 45656
LAT0, LON0, STEP, NLAT, NLON = 6.5, 66.5, 0.25, 129, 135
MISSING = 65535
NORMAL_PERIOD = (1971, 2020)
WORKERS = 8

# Set in the main process before a worker pool is forked, so workers share them without copying.
LAND = None      # flat grid indices of land cells
DATA = None      # uint16 [N_DAYS, n_cells], 0.1 mm
MONTHLY = None   # uint16 [n_years, 12, n_cells], whole mm


def day_index(year, month=1, day=1):
    return (dt.date(year, month, day) - START).days


def month_range(year, month):
    """(first day index, number of days) of a month."""
    d0 = day_index(year, month)
    d1 = day_index(year + 1, 1) if month == 12 else day_index(year, month + 1)
    return d0, d1 - d0


def raw_path(raw_dir, year):
    return raw_dir / f"RF25_ind{year}_rfp25.nc"


def read_year(path):
    """Return (day indices, rain float32 [days, NLAT, NLON]) for one raw file."""
    with netcdf_file(path, "r", mmap=False) as f:
        lat, lon = f.variables["LATITUDE"].data, f.variables["LONGITUDE"].data
        if lat.shape != (NLAT,) or lon.shape != (NLON,) or abs(lat[0] - LAT0) > 1e-6 or abs(lon[0] - LON0) > 1e-6:
            raise ValueError(f"{path.name}: unexpected grid")
        days = np.rint(f.variables["TIME"].data).astype(int) - 1  # TIME 1 = 1901-01-01
        rain = np.asarray(f.variables["RAINFALL"].data, dtype="f4")
    return days, rain


def encode(rain):
    """float mm (-999 = missing) -> uint16 in 0.1 mm, 65535 = missing."""
    out = np.clip(np.rint(rain * 10), 0, MISSING - 1).astype(np.uint16)
    out[rain < 0] = MISSING
    return out


def scan_year(args):
    """Pass 1: which cells have data, and how many days have data."""
    year, path = args
    days, rain = read_year(path)
    valid = rain >= 0
    return year, valid.any(axis=0), int(valid.any(axis=(1, 2)).sum())


def load_year(args):
    """Pass 2: the year's land cells encoded as uint16 [days, n_cells]."""
    year, path = args
    days, rain = read_year(path)
    return days, encode(rain.reshape(len(days), -1)[:, LAND])


def write_gz(path, array):
    """Gzip level 9, mtime=0 (deterministic), little-endian typed array, no header."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(np.ascontiguousarray(array).astype(array.dtype.newbyteorder("<")).tobytes(), 9, mtime=0))


def write_task(task):
    """Worker: write one group of files. Reads the shared DATA / MONTHLY globals."""
    kind, out = task[0], Path(task[1])
    if kind == "cells":  # cell columns [a, b); lat/lon come from the cell's grid position
        _, _, a, b = task
        block = np.ascontiguousarray(DATA[:, a:b].T)
        for i in range(a, b):
            row, col = divmod(int(LAND[i]), NLON)
            write_gz(out / f"{LAT0 + row * STEP:.2f}_{LON0 + col * STEP:.2f}.bin", block[i - a])
    elif kind == "daily":
        _, _, year, month = task
        d0, n = month_range(year, month)
        write_gz(out / f"{year}-{month:02d}.bin", DATA[d0:d0 + n])
    elif kind == "monthly":
        _, _, year = task
        write_gz(out / f"{year}.bin", MONTHLY[year - FIRST_YEAR])
    return 1


def parallel(fn, items, chunksize=1):
    with mp.get_context("fork").Pool(WORKERS) as pool:
        return list(pool.imap_unordered(fn, items, chunksize))


def aggregate(years, partial):
    """Monthly totals (whole mm), annual totals (whole mm) and normals (float32 mm) from DATA."""
    n_years, n_cells = LAST_YEAR - FIRST_YEAR + 1, DATA.shape[1]
    monthly = np.full((n_years, 12, n_cells), MISSING, np.uint16)
    annual = np.full((n_years, n_cells), MISSING, np.uint16)
    normal_years = [y for y in years if NORMAL_PERIOD[0] <= y <= NORMAL_PERIOD[1] and y not in partial]
    nsum = np.zeros((12, n_cells))
    ncnt = np.zeros((12, n_cells))
    for y in years:
        year_sum = np.zeros(n_cells)
        year_missing = np.zeros(n_cells, bool)
        for m in range(12):
            d0, n = month_range(y, m + 1)
            block = DATA[d0:d0 + n]
            missing = (block == MISSING).any(axis=0)
            total = block.sum(axis=0, dtype=np.int64) / 10.0  # mm
            monthly[y - FIRST_YEAR, m] = np.where(missing, MISSING, np.minimum(np.rint(total), MISSING - 1))
            year_sum += total
            year_missing |= missing
            if y in normal_years:
                nsum[m] += np.where(missing, 0, total)
                ncnt[m] += ~missing
        annual[y - FIRST_YEAR] = np.where(year_missing, MISSING, np.minimum(np.rint(year_sum), MISSING - 1))
    with np.errstate(invalid="ignore", divide="ignore"):
        normals = np.where(ncnt > 0, nsum / ncnt, np.nan).astype("<f4")
    return monthly, annual, normals, normal_years


def india_series(land_lat):
    """All-India daily mean (0.1 mm): cos(lat)-weighted over the cells that have data that day."""
    w = np.cos(np.radians(land_lat))
    out = np.empty(N_DAYS, np.uint16)
    for a in range(0, N_DAYS, 1000):
        v = DATA[a:a + 1000].astype(np.float64)
        ok = v != MISSING
        den = ok @ w
        num = np.where(ok, v, 0) @ w
        with np.errstate(invalid="ignore", divide="ignore"):
            mean = num / den
        out[a:a + 1000] = np.where(den > 0, np.minimum(np.rint(mean), MISSING - 1), MISSING)
    return out


def swap_in(tmp, out):
    """Carry over files we don't produce from the old tree, then atomically replace it."""
    if out.exists():
        for src in out.rglob("*"):
            rel = src.relative_to(out)
            if src.is_file() and rel.parts[0] not in ("cells", "maps") and not (tmp / rel).exists():
                (tmp / rel).parent.mkdir(parents=True, exist_ok=True)
                os.link(src, tmp / rel)
        old = out.with_name(f".{out.name}.old-{os.getpid()}")
        out.rename(old)
        tmp.rename(out)
        shutil.rmtree(old)
    else:
        tmp.rename(out)


def main():
    global LAND, DATA, MONTHLY
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--raw", default="raw")
    ap.add_argument("--out", default="data/v2025")
    args = ap.parse_args()
    raw_dir, out = ROOT / args.raw, ROOT / args.out
    t0 = time.time()

    files = {y: raw_path(raw_dir, y) for y in range(FIRST_YEAR, LAST_YEAR + 1) if raw_path(raw_dir, y).exists()}
    if not files:
        sys.exit(f"no raw files in {raw_dir}")
    print(f"{len(files)} raw years: {min(files)}-{max(files)}", flush=True)

    # Pass 1: land mask (union over years) and per-year consistency / completeness.
    scans = {y: (mask, ndays) for y, mask, ndays in parallel(scan_year, files.items())}
    union = np.zeros((NLAT, NLON), bool)
    for mask, _ in scans.values():
        union |= mask
    for y in sorted(scans):
        if not (scans[y][0] == union).all():
            print(f"WARNING: {y} land mask differs from the union "
                  f"({int(scans[y][0].sum())} cells vs {int(union.sum())})", flush=True)
    years = sorted(files)
    partial = {y: scans[y][1] for y in years
               if scans[y][1] < day_index(y + 1) - day_index(y)}  # days with data < days in year
    LAND = np.flatnonzero(union.ravel())
    n_cells = len(LAND)
    land_lat = LAT0 + (LAND // NLON) * STEP
    print(f"{n_cells} land cells, partial years: {partial or 'none'}  ({time.time() - t0:.0f}s)", flush=True)

    # Pass 2: load every year into one array (days x cells).
    DATA = np.full((N_DAYS, n_cells), MISSING, np.uint16)
    with mp.get_context("fork").Pool(WORKERS) as pool:
        for days, enc in pool.imap_unordered(load_year, files.items()):
            DATA[days] = enc
    print(f"loaded {DATA.nbytes / 1e6:.0f} MB array ({time.time() - t0:.0f}s)", flush=True)

    # Aggregates.
    MONTHLY, annual, normals, normal_years = aggregate(years, partial)
    india = india_series(land_lat)
    grid = np.full(NLAT * NLON, -1, "<i2")
    grid[LAND] = np.arange(n_cells)
    print(f"aggregated ({time.time() - t0:.0f}s)", flush=True)

    # Write everything into a temp tree next to the output.
    for stale in out.parent.glob(f".{out.name}.tmp-*"):
        shutil.rmtree(stale, ignore_errors=True)
    tmp = out.parent / f".{out.name}.tmp-{os.getpid()}"
    tmp.mkdir(parents=True)
    write_gz(tmp / "grid.bin", grid)
    write_gz(tmp / "regions" / "india.bin", india)
    write_gz(tmp / "maps" / "annual.bin", annual)
    write_gz(tmp / "maps" / "normals.bin", normals)
    tasks = [("cells", str(tmp / "cells"), a, min(a + 50, n_cells)) for a in range(0, n_cells, 50)]
    tasks += [("daily", str(tmp / "maps" / "daily"), y, m) for y in years for m in range(1, 13)]
    tasks += [("monthly", str(tmp / "maps" / "monthly"), y) for y in years]
    parallel(write_task, tasks)

    old_meta = {}
    if (out / "meta.json").exists():
        old_meta = json.loads((out / "meta.json").read_text())
    meta = {
        "version": "v2025",
        "start": START.isoformat(),
        "end": f"{LAST_YEAR}-12-31",
        "n_days": N_DAYS,
        "first_year": FIRST_YEAR,
        "last_year": LAST_YEAR,
        "grid": {"lat0": LAT0, "lon0": LON0, "step": STEP, "nlat": NLAT, "nlon": NLON},
        "n_cells": n_cells,
        "daily_scale": 0.1,
        "missing": MISSING,
        "years_present": years,
        "years_partial": {str(y): n for y, n in partial.items()},
        "normal_period": list(NORMAL_PERIOD),
        "normal_years_used": normal_years,
        "has_regions": bool(old_meta.get("has_regions", False)),  # phase-2 flags survive a rebuild
        "has_places": bool(old_meta.get("has_places", False)),
        "built_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "India Meteorological Department (IMD) Pune, 0.25° daily gridded rainfall",
        "citation": "Pai D.S. et al. (2014), MAUSAM 65(1), 1–18",
    }
    (tmp / "meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")

    swap_in(tmp, out)

    sizes = [p.stat().st_size for p in out.rglob("*") if p.is_file()]
    cell_sizes = [p.stat().st_size for p in (out / "cells").iterdir()]
    print(f"done in {time.time() - t0:.0f}s: {len(sizes)} files, {sum(sizes) / 1e6:.1f} MB total in {out}")
    print(f"cell files: {len(cell_sizes)}, size KB min/avg/max = {min(cell_sizes) / 1e3:.1f} / "
          f"{sum(cell_sizes) / len(cell_sizes) / 1e3:.1f} / {max(cell_sizes) / 1e3:.1f}")


if __name__ == "__main__":
    main()

"""Build district / state rainfall series and the cell -> region lookup (FORMAT.md, "Regions").

Usage (needs data/v2025 from build_shards.py):
    python3 -I pipeline/build_regions.py [--data data/v2025] [--external external] [--csv pipeline/out/region_weights.csv]

Writes regions/index.json, regions/state/*.bin, regions/district/*.bin, regions/cell_region.bin and sets
meta.has_regions = true. Also writes pipeline/out/region_weights.csv and pipeline/out/district_ids.json
(shapeID of each district in index order, used by build_places.py).
Re-run it after every build_shards.py run that changes rainfall values (the series are derived from the cells).
"""
import argparse
import gzip
import json
import os
import re
import shutil
import sys
import time
import unicodedata
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import shape
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
LAT0, LON0, STEP, NLAT, NLON = 6.5, 66.5, 0.25, 129, 135
N_DAYS = 45656
MISSING = 65535
MIN_AREA = 1e-8  # deg^2; smaller overlaps are numerical slivers along shared borders
ATTRIBUTION = (
    "District boundaries: geoBoundaries gbOpen IND ADM2, from Pathways Data Pvt. Ltd. and the Local Government "
    "Directory, ODbL 1.0. State boundaries: DataMeet via geoBoundaries, CC BY 2.5 IN. District and state rainfall "
    "averages are a database derived from ODbL data and are published under ODbL 1.0."
)


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def polygonal(g):
    """make_valid, keeping only the polygon parts."""
    g = shapely.make_valid(g)
    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    parts = [p for p in getattr(g, "geoms", []) if p.geom_type in ("Polygon", "MultiPolygon")]
    return shapely.union_all(parts) if parts else shapely.Polygon()


def load_features(path):
    feats = json.loads(Path(path).read_text())["features"]
    return [(f["properties"], polygonal(shape(f["geometry"]))) for f in feats]


def write_gz(path, arr):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(np.ascontiguousarray(arr).astype(arr.dtype.newbyteorder("<")).tobytes(), 9, mtime=0))


def read_gz(path, dtype):
    return np.frombuffer(gzip.decompress(Path(path).read_bytes()), dtype=dtype)


def bbox(g):
    return [round(v, 4) for v in g.bounds]


def replace_dir_entry(src, dst):
    """Move src over dst (file or folder); the old dst is deleted afterwards."""
    old = None
    if dst.exists():
        old = dst.with_name(f".old-{os.getpid()}-{dst.name}")
        dst.rename(old)
    src.rename(dst)
    if old is not None:
        shutil.rmtree(old) if old.is_dir() else old.unlink()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/v2025")
    ap.add_argument("--external", default="external")
    ap.add_argument("--csv", default="pipeline/out/region_weights.csv")
    args = ap.parse_args()
    data, ext, csv_path = ROOT / args.data, ROOT / args.external, ROOT / args.csv
    t0 = time.time()

    # --- land cells (from the shards) and their squares ---
    grid = read_gz(data / "grid.bin", "<i2")
    land = np.flatnonzero(grid >= 0)
    n_cells = len(land)
    cell_lat = LAT0 + (land // NLON) * STEP
    cell_lon = LON0 + (land % NLON) * STEP
    h = STEP / 2
    boxes = shapely.box(cell_lon - h, cell_lat - h, cell_lon + h, cell_lat + h)
    cell_tree = STRtree(boxes)
    cos_lat = np.cos(np.radians(cell_lat))

    # --- boundaries ---
    states_raw = load_features(ext / "geoboundaries" / "IND-ADM1_simplified.geojson")
    districts_raw = load_features(ext / "geoboundaries" / "IND-ADM2.geojson")
    print(f"{len(states_raw)} states, {len(districts_raw)} districts loaded ({time.time() - t0:.0f}s)", flush=True)

    # --- states: sorted by name, codes from shapeISO ---
    states_raw.sort(key=lambda sp: sp[0]["shapeName"].casefold())
    state_codes = []
    for props, _ in states_raw:
        code = (props.get("shapeISO") or "").removeprefix("IN-") or slug(props["shapeName"]).upper()
        state_codes.append(code)
    assert len(set(state_codes)) == len(state_codes), "duplicate state codes"
    state_geoms = [g for _, g in states_raw]
    state_tree = STRtree(state_geoms)

    # --- district -> state (ADM1 polygon with the largest overlap), and cell overlaps ---
    n_d = len(districts_raw)
    d_state = np.zeros(n_d, int)
    d_share = np.zeros(n_d)
    d_cells = []                       # per district: (cell positions, areas in deg^2)
    best_area = np.zeros(n_cells)      # per cell: area of its largest district overlap
    best_dist = np.full(n_cells, -1)
    for i, (props, g) in enumerate(districts_raw):
        shapely.prepare(g)
        cand = state_tree.query(g, predicate="intersects")
        overlap = shapely.area(shapely.intersection(np.array(state_geoms, dtype=object)[cand], g))
        d_state[i] = cand[int(np.argmax(overlap))] if len(cand) else -1
        d_share[i] = overlap.max() / g.area if len(cand) else 0.0
        idx = cell_tree.query(g, predicate="intersects")
        area = np.full(len(idx), STEP * STEP)
        inside = shapely.contains(g, boxes[idx])
        part = idx[~inside]
        if len(part):
            area[~inside] = shapely.area(shapely.intersection(boxes[part], g))
        keep = area > MIN_AREA
        idx, area = idx[keep], area[keep]
        d_cells.append((idx, area))
        better = area > best_area[idx]
        best_area[idx[better]] = area[better]
        best_dist[idx[better]] = i
    print(f"overlaps computed ({time.time() - t0:.0f}s)", flush=True)

    # --- order districts by (state name, district name), assign codes ---
    order = sorted(range(n_d), key=lambda i: (states_raw[d_state[i]][0]["shapeName"].casefold(),
                                              districts_raw[i][0]["shapeName"].casefold(),
                                              districts_raw[i][0]["shapeID"]))
    rank = np.empty(n_d, int)
    rank[order] = np.arange(n_d)
    codes, seen = [], set()
    for i in order:
        base = f"{state_codes[d_state[i]]}-{slug(districts_raw[i][0]['shapeName'])}"
        code, k = base, 2
        while code in seen:
            code, k = f"{base}-{k}", k + 1
        seen.add(code)
        codes.append(code)

    # --- weights: district rows, then states as the sum of their districts ---
    W = np.zeros((n_d + len(states_raw), n_cells))
    for pos, i in enumerate(order):
        idx, area = d_cells[i]
        W[pos, idx] = area * cos_lat[idx]
    for pos, i in enumerate(order):
        W[n_d + d_state[i]] += W[pos]
    n_reg_cells = (W > 0).sum(axis=1)

    # --- cell_region ---
    cell_region = np.full((n_cells, 2), -1, "<i2")
    has = best_dist >= 0
    cell_region[has, 1] = rank[best_dist[has]]
    cell_region[has, 0] = d_state[best_dist[has]]

    # --- index.json ---
    def entry(code, name, g, cells, state=None):
        e = {"code": code, "name": name}
        if state is not None:
            e["state"] = state
        e["center"] = [round(v, 4) for v in g.representative_point().coords[0]]
        e["bbox"] = bbox(g)
        e["cells"] = int(cells)
        return e
    index = {
        "states": [entry(state_codes[s], states_raw[s][0]["shapeName"], states_raw[s][1], n_reg_cells[n_d + s])
                   for s in range(len(states_raw))],
        "districts": [entry(codes[pos], districts_raw[i][0]["shapeName"], districts_raw[i][1], n_reg_cells[pos],
                            int(d_state[i])) for pos, i in enumerate(order)],
        "attribution": ATTRIBUTION,
    }

    # --- series: weighted mean over the cells present each day ---
    cells = np.empty((n_cells, N_DAYS), np.uint16)
    for c, g in enumerate(land):
        row, col = divmod(int(g), NLON)
        cells[c] = read_gz(data / "cells" / f"{LAT0 + row * STEP:.2f}_{LON0 + col * STEP:.2f}.bin", "<u2")
    print(f"cells loaded ({time.time() - t0:.0f}s)", flush=True)
    series = np.empty((len(W), N_DAYS), np.uint16)
    for a in range(0, N_DAYS, 1000):
        v = cells[:, a:a + 1000].T.astype(np.float64)
        ok = v != MISSING
        num = np.where(ok, v, 0) @ W.T
        den = ok.astype(np.float64) @ W.T
        with np.errstate(invalid="ignore", divide="ignore"):
            mean = num / den
        series[:, a:a + 1000] = np.where(den > 1e-12, np.minimum(np.rint(mean), MISSING - 1), MISSING).T
    del cells
    print(f"series computed ({time.time() - t0:.0f}s)", flush=True)

    # --- write into a temp folder, then swap into data/regions ---
    tmp = data / f".regions.tmp-{os.getpid()}"
    shutil.rmtree(tmp, ignore_errors=True)
    for stale in data.glob(".regions.tmp-*"):
        shutil.rmtree(stale, ignore_errors=True)
    tmp.mkdir()
    for pos, d in enumerate(index["districts"]):
        if d["cells"]:
            write_gz(tmp / "district" / f"{d['code']}.bin", series[pos])
    for s, st in enumerate(index["states"]):
        if st["cells"]:
            write_gz(tmp / "state" / f"{st['code']}.bin", series[n_d + s])
    write_gz(tmp / "cell_region.bin", cell_region)
    (tmp / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n")
    (data / "regions").mkdir(exist_ok=True)
    for name in ("district", "state", "cell_region.bin", "index.json"):
        if (tmp / name).exists():
            replace_dir_entry(tmp / name, data / "regions" / name)
        elif (data / "regions" / name).exists():
            replace_dir_entry(data / "regions" / name, tmp / name)  # nothing new: drop the stale one
    shutil.rmtree(tmp, ignore_errors=True)

    meta = json.loads((data / "meta.json").read_text())
    meta["has_regions"] = True
    (data / "meta.json.tmp").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    os.replace(data / "meta.json.tmp", data / "meta.json")

    # --- transparency files ---
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with open(csv_path, "w") as f:
        f.write("district_code,cellId,weight\n")
        for pos, d in enumerate(index["districts"]):
            for c in np.flatnonzero(W[pos]):
                f.write(f"{d['code']},{c},{W[pos, c]:.8g}\n")
    (csv_path.parent / "district_ids.json").write_text(
        json.dumps([districts_raw[i][0]["shapeID"] for i in order]) + "\n")

    # --- report ---
    zero_s = [s["name"] for s in index["states"] if s["cells"] == 0]
    zero_d = [f"{d['name']} ({index['states'][d['state']]['code']})" for d in index["districts"] if d["cells"] == 0]
    print(f"\nstates: {len(index['states'])}, districts: {len(index['districts'])}, "
          f"region .bin files: {len(index['states']) + len(index['districts']) - len(zero_s) - len(zero_d)}")
    print(f"states with 0 cells ({len(zero_s)}): {zero_s}")
    print(f"districts with 0 cells ({len(zero_d)}): {zero_d}")
    print(f"land cells with no region (cell_region -1): {int((~has).sum())} of {n_cells}")
    low = [(d_share[i], districts_raw[i][0]["shapeName"], states_raw[d_state[i]][0]["shapeName"]) for i in order
           if d_share[i] < 0.9]
    print(f"districts whose largest overlap with their assigned state is < 90%: {len(low)}")
    for share, name, st in sorted(low):
        print(f"   {name} -> {st}: {share:.1%}")
    print(f"district->state shares: min {d_share.min():.1%}, median {np.median(d_share):.1%}")
    per_state = np.bincount(d_state, minlength=len(states_raw))
    print("districts per state:", {state_codes[s]: int(n) for s, n in enumerate(per_state)})
    print(f"weights CSV: {csv_path} ({sum((W[:n_d] > 0).sum(axis=1))} rows); done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    sys.exit(main())

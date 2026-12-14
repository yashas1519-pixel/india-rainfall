"""Build the place-name search index (FORMAT.md, "Places") from the GeoNames India dump.

Usage (needs data/v2025 from build_shards.py and build_regions.py):
    python3 -I pipeline/build_places.py [--data data/v2025] [--external external]

Writes places/top.json, places/p/*.json, places/keys.json and sets meta.has_places = true.
Reads regions/index.json and pipeline/out/district_ids.json (both written by build_regions.py).
"""
import argparse
import difflib
import gzip
import json
import os
import re
import shutil
import sys
import time
import unicodedata
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
LAT0, LON0, STEP, NLAT, NLON = 6.5, 66.5, 0.25, 129, 135
MAX_SHARD = 2500          # entries per 3-char key before splitting into 4-char keys
MAX_ALTS = 6
NEAREST_DISTRICT_DEG = 0.05
CODES = {"PPL", "PPLA", "PPLA2", "PPLA3", "PPLA4", "PPLC", "PPLX", "PPLL", "PPLF", "PPLR", "PPLS"}
TOWN_CODES = {"PPLC", "PPLA", "PPLA2", "PPLA3", "PPLA4"}
VILLAGE_CODES = {"PPL", "PPLF", "PPLR", "PPLS", "PPLL"}
ALT_OK = re.compile(r"^[A-Za-z][A-Za-z .'-]*$")


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def read_gz(path, dtype):
    return np.frombuffer(gzip.decompress(Path(path).read_bytes()), dtype=dtype)


def replace_dir_entry(src, dst):
    old = None
    if dst.exists():
        old = dst.with_name(f".old-{os.getpid()}-{dst.name}")
        dst.rename(old)
    src.rename(dst)
    if old is not None:
        shutil.rmtree(old) if old.is_dir() else old.unlink()


def pick_alts(name, alternatenames):
    """Up to MAX_ALTS distinct ASCII alternate names, preferring ones unlike the name and each other."""
    seen = {norm(name)}
    cands = []
    for a in alternatenames.split(","):
        a = a.strip()
        n = norm(a)
        if len(a) < 3 or not ALT_OK.match(a) or not a[0].isupper() or (a.isupper() and len(a) <= 4) or n in seen:
            continue  # codes (PNQ, BOM), URLs, non-ASCII scripts, lower-case romanisations, duplicates
        seen.add(n)
        cands.append((a, n))
    chosen, rest = [], []
    for a, n in cands:
        similar = norm(name) and difflib.SequenceMatcher(None, norm(name), n).ratio() > 0.85
        similar = similar or any(difflib.SequenceMatcher(None, c[1], n).ratio() > 0.85 for c in chosen)
        (rest if similar else chosen).append((a, n))
    return [a for a, _ in (chosen + rest)[:MAX_ALTS]]


def to_cells(lat, lon, grid):
    """Location -> cellId by the FORMAT.md rule (snap; else nearest land cell within +-3 cells), -1 if none."""
    row = np.floor((lat - LAT0) / STEP + 0.5).astype(int)
    col = np.floor((lon - LON0) / STEP + 0.5).astype(int)
    ok = (row >= 0) & (row < NLAT) & (col >= 0) & (col < NLON)
    cell = np.full(len(lat), -1)
    cell[ok] = grid[row[ok] * NLON + col[ok]]
    todo = np.flatnonzero(cell < 0)
    best = np.full(len(todo), np.inf)
    la, lo = np.radians(lat[todo]), np.radians(lon[todo])
    for dr in range(-3, 4):
        for dc in range(-3, 4):
            r, c = row[todo] + dr, col[todo] + dc
            valid = (r >= 0) & (r < NLAT) & (c >= 0) & (c < NLON)
            g = np.full(len(todo), -1)
            g[valid] = grid[r[valid] * NLON + c[valid]]
            clat, clon = np.radians(LAT0 + r * STEP), np.radians(LON0 + c * STEP)
            a = np.sin((clat - la) / 2) ** 2 + np.cos(la) * np.cos(clat) * np.sin((clon - lo) / 2) ** 2
            dist = np.where(g >= 0, 2 * np.arcsin(np.sqrt(a)), np.inf)
            closer = dist < best
            best[closer] = dist[closer]
            cell[todo[closer]] = g[closer]
    return cell


def to_districts(lat, lon, geoms):
    """Index of the district polygon containing each point; else nearest within 0.05 deg; else -1."""
    pts = shapely.points(lon, lat)
    tree = STRtree(geoms)
    out = np.full(len(pts), -1)
    pi, gi = tree.query(pts, predicate="within")
    order = np.lexsort((gi, pi))  # first (lowest) polygon index per point
    pi, gi = pi[order], gi[order]
    first = np.r_[True, pi[1:] != pi[:-1]]
    out[pi[first]] = gi[first]
    miss = np.flatnonzero(out < 0)
    if len(miss):
        pi, gi = tree.query_nearest(pts[miss], max_distance=NEAREST_DISTRICT_DEG, all_matches=False)
        out[miss[pi]] = gi
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/v2025")
    ap.add_argument("--external", default="external")
    args = ap.parse_args()
    data, ext = ROOT / args.data, ROOT / args.external
    t0 = time.time()

    grid = read_gz(data / "grid.bin", "<i2").astype(int)
    index = json.loads((data / "regions" / "index.json").read_text())
    d_state = [d["state"] for d in index["districts"]]
    ids = json.loads((ROOT / "pipeline" / "out" / "district_ids.json").read_text())
    assert len(ids) == len(d_state), "district_ids.json does not match regions/index.json: re-run build_regions.py"
    feats = {f["properties"]["shapeID"]: f for f in
             json.loads((ext / "geoboundaries" / "IND-ADM2.geojson").read_text())["features"]}
    geoms = [shapely.make_valid(shapely.geometry.shape(feats[i]["geometry"])) for i in ids]
    shapely.prepare(geoms)

    # --- read the GeoNames rows we keep ---
    rows, skipped_code = [], 0
    with open(ext / "geonames" / "IN.txt", encoding="utf-8") as f:
        for line in f:
            c = line.rstrip("\n").split("\t")
            if c[6] != "P":
                continue
            if c[7] not in CODES:
                skipped_code += 1
                continue
            rows.append(c)
    print(f"{len(rows)} populated places kept, {skipped_code} class-P rows skipped by code ({time.time() - t0:.0f}s)",
          flush=True)
    lat = np.array([float(r[4]) for r in rows])
    lon = np.array([float(r[5]) for r in rows])

    cell = to_cells(lat, lon, grid)
    inside = cell >= 0
    print(f"{int((~inside).sum())} places dropped (no land cell within 3 cells); mapping districts "
          f"({time.time() - t0:.0f}s)", flush=True)
    rows = [r for r, k in zip(rows, inside) if k]
    lat, lon, cell = lat[inside], lon[inside], cell[inside]
    dist = to_districts(lat, lon, geoms)
    print(f"districts assigned ({time.time() - t0:.0f}s)", flush=True)

    # --- entries ---
    entries, norms = [], []   # norms[i] = all normalised names of entry i (name first, then alts)
    for r, la, lo, ce, di in zip(rows, lat, lon, cell, dist):
        code, pop = r[7], int(r[14] or 0)
        if code == "PPLX":
            kind = 2
        elif code in TOWN_CODES or pop >= 1000:
            kind = 0
        else:
            kind = 1
        e = [r[1], round(float(la), 4), round(float(lo), 4), int(ce), d_state[di] if di >= 0 else -1,
             int(di), pop, kind]
        names = [norm(r[1])]
        if kind == 0:
            alts = pick_alts(r[1], r[3])
            if alts:
                e.append(alts)
                names += [norm(a) for a in alts]
        entries.append(e)
        norms.append([n for n in names if n])

    def sort_key(i):
        e = entries[i]
        return (0, -e[6], e[0]) if e[7] == 0 else (1, 0, e[0])

    # --- shards: 3-char keys, over-full keys split to 4 chars ---
    by3 = defaultdict(set)
    for i, ns in enumerate(norms):
        for n in ns:
            by3[n[:3].ljust(3, "_")].add(i)
    shards = {}
    for k, members in by3.items():
        if len(members) <= MAX_SHARD:
            shards[k] = members
            continue
        for i in members:
            for n in norms[i]:
                if n.startswith(k.rstrip("_")) and n[:3].ljust(3, "_") == k:
                    shards.setdefault(n[:4].ljust(4, "_"), set()).add(i)

    tmp = data / f".places.tmp-{os.getpid()}"
    for stale in data.glob(".places.tmp-*"):
        shutil.rmtree(stale, ignore_errors=True)
    (tmp / "p").mkdir(parents=True)

    def dump(path, idxs):
        body = ",".join(json.dumps(entries[i], ensure_ascii=False, separators=(",", ":")) for i in idxs)
        path.write_text('{"entries":[' + body + "]}\n", encoding="utf-8")
        return path.stat().st_size

    top = sorted((i for i, e in enumerate(entries) if e[7] == 0), key=sort_key)
    top_raw = dump(tmp / "top.json", top)
    biggest = (0, "", 0)
    for k, members in shards.items():
        size = dump(tmp / "p" / f"{k}.json", sorted(members, key=sort_key))
        if len(members) > biggest[0]:
            biggest = (len(members), k, size)
    keys = sorted(shards)
    (tmp / "keys.json").write_text(json.dumps({"keys": keys}, separators=(",", ":")) + "\n")

    replace_dir_entry(tmp, data / "places")
    meta = json.loads((data / "meta.json").read_text())
    meta["has_places"] = True
    (data / "meta.json.tmp").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    os.replace(data / "meta.json.tmp", data / "meta.json")

    # --- report ---
    kinds = [sum(e[7] == k for e in entries) for k in range(3)]
    gz = lambda p: len(gzip.compress(p.read_bytes(), 6))
    places = data / "places"
    total = sum(p.stat().st_size for p in places.rglob("*") if p.is_file())
    sizes = [p.stat().st_size for p in (places / "p").iterdir()]
    big_path = places / "p" / f"{biggest[1]}.json"
    print(f"\nplaces: {len(entries)} (towns {kinds[0]}, villages {kinds[1]}, localities {kinds[2]})")
    print(f"without a district: {sum(e[5] < 0 for e in entries)}; without any search key (non-Latin names): "
          f"{sum(not n for n in norms)}")
    print(f"shard files: {len(keys)} ({sum(len(k) == 4 for k in keys)} are 4-char keys), "
          f"largest {biggest[1]!r}: {biggest[0]} entries, {biggest[2] / 1e3:.0f} KB raw / {gz(big_path) / 1e3:.0f} KB gz; "
          f"avg shard {sum(sizes) / len(sizes) / 1e3:.0f} KB")
    print(f"top.json: {len(top)} entries, {top_raw / 1e3:.0f} KB raw / {gz(places / 'top.json') / 1e3:.0f} KB gz")
    print(f"places/ total: {total / 1e6:.1f} MB raw in {len(keys) + 2} files; done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    sys.exit(main())

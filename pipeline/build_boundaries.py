"""India and state boundary lines for the Map view, from Survey of India's official boundary files.

Source: Survey of India (https://indiamaps.gov.in/soiapp/), as republished by DataMeet in
https://github.com/datameet/maps/tree/master/Survey-of-India-Index-Maps (IndiaBoundary, StateBoundary; added 2018).
`python3 -I pipeline/download_external.py` downloads them into external/soi/.

The 2018 files predate the Ladakh Union Territory (2019), so the Jammu & Kashmir / Ladakh line is added from the
state boundaries the project already uses (external/geoboundaries, DataMeet, CC BY 2.5 IN): Ladakh is the old
Leh and Kargil districts, and only that shared line is taken. Everything else is Survey of India linework.

Also writes one file per state for the Map's state view, web/public/geo/states/{code}.json:
  {"code", "name", "bbox": [minLon, minLat, maxLon, maxLat], "outline": [ring, ...], "districts": [line, ...]}
  The outline is the Survey of India state polygon (Jammu & Kashmir split from Ladakh along the 2019 line; Dadra &
  Nagar Haveli and Daman & Diu merged). District lines are the internal edges of the 2021 district set the app uses
  for district averages (external/geoboundaries/IND-ADM2_simplified.geojson, geoBoundaries gbOpen, ODbL 1.0): only
  edges shared by two real districts are drawn. That file has no districts for PoK and one "DATA NOT AVAILABLE"
  placeholder for Gilgit-Baltistan and Aksai Chin, so the edges facing those areas (which follow the Line of Control and
  the Line of Actual Control, not drawn on Survey of India's maps) are never drawn.

Writes web/public/geo/india-boundaries.json:
  {"source": ..., "outline": [[ring], ...], "states": [[line], ...]}   (rings and lines are flat [lon, lat, lon, lat, ...]
  arrays in degrees, 3 decimals ≈ 100 m; the outline is India's land area incl. all territory shown by Survey of India.)

Usage: python3 -I pipeline/build_boundaries.py [--inspect]
"""
import json
import math
import re
import struct
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parent.parent
SOI = ROOT / "external" / "soi"
GEOB = ROOT / "external" / "geoboundaries" / "IND-ADM1_simplified.geojson"
OUT = ROOT / "web" / "public" / "geo" / "india-boundaries.json"
STATES_OUT = ROOT / "web" / "public" / "geo" / "states"
ADM2 = ROOT / "external" / "geoboundaries" / "IND-ADM2_simplified.geojson"
INDEX = ROOT / "data" / "v2025" / "regions" / "index.json"
DISTRICT_SIMPLIFY = 0.004  # degrees (~400 m): states are drawn much larger than India
DISTRICT_INSET = 0.02      # degrees: district edges closer than this to the state's edge are the state edge itself

R = 6378137.0          # Web Mercator sphere (the files' .prj: WGS_1984_Web_Mercator_Auxiliary_Sphere)
SIMPLIFY = 0.01        # degrees (~1 km): 25x finer than one 0.25° grid cell (~27 km), well below a screen pixel
MIN_ISLAND = 0.0002    # deg² (~2.4 km²): smaller islets are dropped from the outline
SNAP = 0.001           # degrees (~110 m): tolerance for two states' digitised edges to count as shared
DECIMALS = 3


# ------------------------------------------------------------------ minimal Shapefile (.shp polygons) and .dbf readers

def read_dbf(path: Path) -> list[dict]:
    b = path.read_bytes()
    n, hlen, rlen = struct.unpack("<IHH", b[4:12])
    fields, off = [], 32
    while b[off] != 0x0D:
        name = b[off:off + 11].split(b"\0")[0].decode("latin-1")
        ftype, flen = chr(b[off + 11]), b[off + 16]
        fields.append((name, ftype, flen))
        off += 32
    rows = []
    for i in range(n):
        r = hlen + i * rlen + 1  # skip the deletion flag
        row = {}
        for name, _, flen in fields:
            row[name] = b[r:r + flen].decode("utf-8", "replace").strip()
            r += flen
        rows.append(row)
    return rows


def read_shp_polygons(path: Path) -> list[list[np.ndarray]]:
    """Each record -> list of rings (N x 2 arrays, file units)."""
    b = path.read_bytes()
    out, off = [], 100
    while off + 8 <= len(b):
        _, clen = struct.unpack(">ii", b[off:off + 8])
        c = off + 8
        stype = struct.unpack("<i", b[c:c + 4])[0]
        rings = []
        if stype in (5, 15, 25):  # Polygon, PolygonZ, PolygonM
            nparts, npts = struct.unpack("<ii", b[c + 36:c + 44])
            parts = list(struct.unpack(f"<{nparts}i", b[c + 44:c + 44 + 4 * nparts])) + [npts]
            p0 = c + 44 + 4 * nparts
            pts = np.frombuffer(b, "<f8", npts * 2, p0).reshape(-1, 2)
            rings = [pts[parts[k]:parts[k + 1]] for k in range(nparts)]
        out.append(rings)
        off = c + clen * 2
    return out


def merc_to_lonlat(xy: np.ndarray) -> np.ndarray:
    lon = np.degrees(xy[:, 0] / R)
    lat = np.degrees(2 * np.arctan(np.exp(xy[:, 1] / R)) - math.pi / 2)
    return np.column_stack([lon, lat])


def to_geometry(rings: list[np.ndarray]) -> shapely.Geometry:
    """Shapefile rings: outer rings clockwise, holes counter-clockwise; assign each hole to the outer ring holding it."""
    outers, holes = [], []
    for r in rings:
        ll = merc_to_lonlat(r)
        if len(ll) < 4:
            continue
        x, y = ll[:, 0], ll[:, 1]
        signed = 0.5 * np.sum(x[:-1] * y[1:] - x[1:] * y[:-1])
        (outers if signed < 0 else holes).append(ll)
    polys = [shapely.Polygon(o) for o in outers]
    hole_lists = [[] for _ in polys]
    for h in holes:
        pt = shapely.Point(h[0])
        for k, p in enumerate(polys):
            if p.contains(pt):
                hole_lists[k].append(h)
                break
    geoms = [shapely.Polygon(o, hl) for o, hl in zip(outers, hole_lists)]
    return shapely.make_valid(shapely.MultiPolygon(geoms) if len(geoms) > 1 else geoms[0])


def load(name: str):
    recs = read_dbf(SOI / f"{name}.dbf")
    geoms = [to_geometry(r) for r in read_shp_polygons(SOI / f"{name}.shp")]
    return recs, geoms


# ------------------------------------------------------------------ output helpers

def flat(coords) -> list[float]:
    return [round(float(v), DECIMALS) for xy in coords for v in xy]


def rings_of(g) -> list[list[float]]:
    polys = [g] if g.geom_type == "Polygon" else list(getattr(g, "geoms", []))
    out = []
    for p in polys:
        if p.geom_type != "Polygon" or p.is_empty:
            continue
        out.append(flat(p.exterior.coords))
        out.extend(flat(i.coords) for i in p.interiors)
    return out


def lines_of(g) -> list[list[float]]:
    if g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [flat(g.coords)]
    return [x for part in getattr(g, "geoms", []) for x in lines_of(part)]


def main():
    inspect = "--inspect" in sys.argv
    irecs, igeoms = load("IndiaBoundary")
    srecs, sgeoms = load("StateBoundary")
    if inspect:
        print("IndiaBoundary:", len(igeoms), "records; fields:", list(irecs[0].keys()))
        for r, g in list(zip(irecs, igeoms))[:5]:
            print("  ", r, [round(v, 2) for v in g.bounds])
        print("StateBoundary:", len(sgeoms), "records; fields:", list(srecs[0].keys()))
        for r, g in zip(srecs, sgeoms):
            print("  ", r, [round(v, 2) for v in g.bounds])
        return

    india = shapely.make_valid(shapely.union_all(igeoms))
    # Outline: drop islets below MIN_ISLAND (keeps every inhabited Lakshadweep and Andaman & Nicobar island).
    parts = [p for p in getattr(india, "geoms", [india]) if p.geom_type == "Polygon" and p.area >= MIN_ISLAND]
    outline = shapely.simplify(shapely.MultiPolygon(parts), SIMPLIFY, preserve_topology=True)

    # Internal state lines: only the edges two states share (each shared edge once).
    states = [shapely.make_valid(g) for g in sgeoms]
    tree = shapely.STRtree(states)
    shared = []
    for i, a in enumerate(states):
        for j in tree.query(a):
            if j <= i:
                continue
            edge = shapely.intersection(a.boundary, states[j].buffer(SNAP))
            if not edge.is_empty and edge.length > 0:
                shared.append(edge)

    # Jammu & Kashmir / Ladakh line (2019), from the project's current state file, kept inside India's outline.
    gb = {f["properties"]["shapeName"]: shape(f["geometry"]) for f in json.loads(GEOB.read_text())["features"]}
    jk, ladakh = shapely.make_valid(gb["Jammu & Kashmir"]), shapely.make_valid(gb["Ladakh"])
    jk_ladakh = shapely.intersection(jk.boundary, ladakh.buffer(SNAP))
    shared.append(shapely.difference(shapely.intersection(jk_ladakh, india), india.boundary.buffer(0.02)))

    lines = shapely.line_merge(shapely.union_all(shared))
    lines = shapely.simplify(lines, SIMPLIFY, preserve_topology=False)
    out = {
        "source": "Survey of India boundaries (indiamaps.gov.in, 2018, via DataMeet); "
                  "Jammu & Kashmir / Ladakh line from DataMeet state boundaries (CC BY 2.5 IN)",
        "outline": rings_of(outline),
        "states": [ln for ln in lines_of(lines) if len(ln) >= 4],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    state_files(srecs, sgeoms, gb)
    npts = sum(len(r) for r in out["outline"]) // 2 + sum(len(r) for r in out["states"]) // 2
    print(f"wrote {OUT.relative_to(ROOT)}: {len(out['outline'])} outline rings, {len(out['states'])} state lines, "
          f"{npts:,} points, {OUT.stat().st_size / 1024:.0f} KB; India bounds {[round(v, 2) for v in india.bounds]}")


def norm(name: str) -> str:
    return re.sub(r"[^a-z]", "", name.lower().replace("&", "and"))


def state_files(srecs, sgeoms, gb) -> None:
    """One outline + district-lines file per state in regions/index.json (states with IMD cells only)."""
    soi: dict[str, list] = {}
    for r, g in zip(srecs, sgeoms):
        soi.setdefault(norm(r["state"]), []).append(g)
    soi_union = {k: shapely.make_valid(shapely.union_all(v)) for k, v in soi.items()}

    # Ladakh (2019): the part of Survey of India's Jammu & Kashmir that is not in the DataMeet J&K polygon. Keep its
    # largest piece only (slivers along J&K's outer border, where the two sources differ slightly, stay with J&K).
    soi_jk = soi_union[norm("Jammu & Kashmir")]
    rest = shapely.difference(soi_jk, shapely.make_valid(gb["Jammu & Kashmir"]))
    ladakh = max(getattr(rest, "geoms", [rest]), key=lambda p: p.area)
    polys = {
        "JK": shapely.make_valid(shapely.difference(soi_jk, ladakh)),
        "LA": ladakh,
        "DD": shapely.make_valid(shapely.union_all([soi_union[norm("Dadar & Nagar Haveli")], soi_union[norm("Daman & Diu")]])),
    }

    districts = [
        shapely.make_valid(shape(f["geometry"])) for f in json.loads(ADM2.read_text())["features"]
        if not re.search(r"data\s*not\s*available", f["properties"]["shapeName"], re.I)
    ]
    dtree = shapely.STRtree(districts)

    STATES_OUT.mkdir(parents=True, exist_ok=True)
    for st in json.loads(INDEX.read_text())["states"]:
        if not st.get("cells"):
            continue  # outside IMD's grid (Andaman & Nicobar, Lakshadweep)
        poly = polys.get(st["code"]) or soi_union.get(norm(st["name"]))
        if poly is None:
            raise SystemExit(f"no Survey of India polygon for {st['code']} {st['name']}")
        parts = [p for p in getattr(poly, "geoms", [poly]) if p.geom_type == "Polygon" and p.area >= MIN_ISLAND / 4]
        poly = shapely.MultiPolygon(parts) if len(parts) > 1 else parts[0]
        inner = poly.buffer(-DISTRICT_INSET)
        near = list(dtree.query(poly))
        shared = []  # edges two districts share (each once)
        for a in near:
            for b in dtree.query(districts[a]):
                if b <= a:
                    continue
                e = shapely.intersection(districts[a].boundary, districts[b].buffer(SNAP))
                if not e.is_empty and e.length > 0:
                    shared.append(e)
        edges = shapely.union_all(shared) if shared else shapely.MultiLineString()
        dlines = shapely.simplify(shapely.line_merge(shapely.intersection(edges, inner)), DISTRICT_SIMPLIFY)
        doc = {
            "code": st["code"],
            "name": st["name"],
            "bbox": [round(v, 3) for v in poly.bounds],
            "outline": rings_of(shapely.simplify(poly, DISTRICT_SIMPLIFY, preserve_topology=True)),
            "districts": [ln for ln in lines_of(dlines) if len(ln) >= 4],
        }
        (STATES_OUT / f"{st['code']}.json").write_text(json.dumps(doc, separators=(",", ":")))
    files = sorted(STATES_OUT.glob("*.json"))
    print(f"wrote {len(files)} state files to {STATES_OUT.relative_to(ROOT)}: {sum(f.stat().st_size for f in files) / 1024:.0f} KB in all")


if __name__ == "__main__":
    main()

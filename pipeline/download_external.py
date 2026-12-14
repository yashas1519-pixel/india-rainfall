"""Download the boundary and place-name inputs used by build_regions.py, build_places.py and build_boundaries.py.

Usage:
    python3 -I pipeline/download_external.py              # into ./external (skips files already there)
    python3 -I pipeline/download_external.py --dry-run    # only show what would be downloaded

Writes:
    external/geoboundaries/IND-ADM2.geojson              districts, full resolution (geoBoundaries gbOpen, ODbL 1.0)
    external/geoboundaries/IND-ADM1_simplified.geojson   states/UTs (geoBoundaries gbOpen via DataMeet, CC BY 2.5 IN)
    external/geonames/IN.txt                             GeoNames India dump (CC BY 4.0)
    external/soi/{IndiaBoundary,StateBoundary}.*         Survey of India boundaries (2018), as republished by DataMeet

geoBoundaries publishes new snapshots from time to time, so the download URL is looked up through its
API on every run. The published site was built from the snapshot dated Nov 2026 (735 districts, 36 states/UTs).
"""
import argparse
import io
import json
import ssl
import sys
import urllib.request
import zipfile
from pathlib import Path

# python.org builds of Python on macOS ship without a CA bundle; use certifi's when available.
try:
    import certifi
    SSL_CTX = ssl.create_default_context(cafile=certifi.where())
except ImportError:
    SSL_CTX = ssl.create_default_context()

ROOT = Path(__file__).resolve().parent.parent
HEADERS = {"User-Agent": "india-rainfall-pipeline/1.0"}
GB_API = "https://www.geoboundaries.org/api/current/gbOpen/IND/{level}/"
GEONAMES_ZIP = "https://download.geonames.org/export/dump/IN.zip"
SOI_BASE = "https://raw.githubusercontent.com/datameet/maps/master/Survey-of-India-Index-Maps/{name}/{name}.{ext}"


def fetch(url: str, timeout: int = 600) -> bytes:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as resp:
        return resp.read()


def write(dest: Path, data: bytes) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + ".part")
    part.write_bytes(data)
    part.replace(dest)
    print(f"  wrote {dest.relative_to(ROOT)} ({len(data) / 1e6:.1f} MB)")


def geoboundaries(out: Path, level: str, url_key: str, name: str, dry: bool) -> None:
    dest = out / "geoboundaries" / name
    if dest.exists() and not dry:
        print(f"{name}: already there, skipped")
        return
    meta = json.loads(fetch(GB_API.format(level=level), 60))
    url = meta[url_key]
    print(f"{name}: geoBoundaries IND {level}, {meta.get('admUnitCount')} units, "
          f"year {meta.get('boundaryYearRepresented')}, licence: {meta.get('boundaryLicense')}")
    print(f"  {url}")
    if dry:
        return
    data = fetch(url)
    features = json.loads(data)["features"]
    if not features:
        raise SystemExit(f"{name}: download has no features")
    write(dest, data)


def geonames(out: Path, dry: bool) -> None:
    dest = out / "geonames" / "IN.txt"
    if dest.exists() and not dry:
        print("IN.txt: already there, skipped")
        return
    print(f"IN.txt: GeoNames India dump, licence: CC BY 4.0\n  {GEONAMES_ZIP}")
    if dry:
        return
    with zipfile.ZipFile(io.BytesIO(fetch(GEONAMES_ZIP))) as z:
        data = z.read("IN.txt")
    rows = data.count(b"\n")
    if rows < 100_000:
        raise SystemExit(f"IN.txt looks incomplete ({rows} rows)")
    write(dest, data)
    print(f"  {rows:,} rows")


def soi(out: Path, dry: bool) -> None:
    """Survey of India's India and state boundary shapefiles (Web Mercator), used for the map's border and state lines."""
    for name in ("IndiaBoundary", "StateBoundary"):
        for ext in ("shp", "shx", "dbf", "prj", "cpg"):
            dest = out / "soi" / f"{name}.{ext}"
            url = SOI_BASE.format(name=name, ext=ext)
            if dest.exists() and not dry:
                continue
            print(f"{dest.name}: {url}")
            if not dry:
                write(dest, fetch(url))


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default="external", help="output folder (default: external)")
    ap.add_argument("--dry-run", action="store_true", help="show what would be downloaded")
    args = ap.parse_args(argv)
    out = Path(args.out) if Path(args.out).is_absolute() else ROOT / args.out
    geoboundaries(out, "ADM2", "gjDownloadURL", "IND-ADM2.geojson", args.dry_run)
    geoboundaries(out, "ADM1", "simplifiedGeometryGeoJSON", "IND-ADM1_simplified.geojson", args.dry_run)
    geonames(out, args.dry_run)
    soi(out, args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

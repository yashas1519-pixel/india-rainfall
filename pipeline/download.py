"""Download IMD 0.25° daily gridded rainfall (one NetCDF per year) and verify each file.

Usage:
    python3 -I pipeline/download.py                 # all years 1901-2025 into ./raw
    python3 -I pipeline/download.py 2020 2025       # a range of years
    python3 -I pipeline/download.py --verify-only   # just re-check what is on disk

Safe to re-run: years already downloaded and valid are skipped.
Each file is written to a .part file first and renamed only after it passes the checks.
"""
import calendar
import ssl
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
from scipy.io import netcdf_file

URL = "https://imdpune.gov.in/cmpg/Griddata/RF25.php"
RAW = Path(__file__).resolve().parent.parent / "raw"
FIRST, LAST = 1901, 2025
WORKERS = 2          # be polite to the IMD server
RETRIES = 4
NLAT, NLON = 129, 135

# python.org builds of Python on macOS ship without a CA bundle; use certifi's (verification stays on).
try:
    import certifi
    SSL_CTX = ssl.create_default_context(cafile=certifi.where())
except ImportError:
    SSL_CTX = ssl.create_default_context()


def path_for(year: int) -> Path:
    return RAW / f"RF25_ind{year}_rfp25.nc"


def check(path: Path, year: int) -> str:
    """Return '' if the file is a complete, valid year; otherwise a short reason."""
    with open(path, "rb") as fh:
        if fh.read(3) != b"CDF":
            return "not a NetCDF file"
    try:
        with netcdf_file(path, "r", mmap=False) as f:
            rain = f.variables["RAINFALL"]
            t = f.variables["TIME"].data
            days = 366 if calendar.isleap(year) else 365
            if rain.shape[1:] != (NLAT, NLON):
                return f"unexpected grid {rain.shape[1:]}"
            # TIME is 'days since 1900-12-31'; first day of the year must match
            first_day = (np.datetime64(f"{year}-01-01") - np.datetime64("1900-12-31")).astype(int)
            if int(t[0]) != first_day:
                return f"time starts at day {int(t[0])}, expected {first_day}"
            if rain.shape[0] != days:
                return f"partial year: {rain.shape[0]} of {days} days"
            sample = np.asarray(rain.data[::30], dtype="f4")
            if not ((sample == -999) | (sample >= 0)).all():
                return "unexpected negative values"
    except Exception as exc:  # corrupt / truncated file
        return f"unreadable: {exc.__class__.__name__}: {exc}"
    return ""


def fetch(year: int) -> tuple[int, str]:
    dest = path_for(year)
    if dest.exists() and not check(dest, year):
        return year, "ok (already had it)"
    part = dest.with_suffix(".part")
    body = urllib.parse.urlencode({"RF25": str(year)}).encode()
    last_err = ""
    for attempt in range(1, RETRIES + 1):
        try:
            req = urllib.request.Request(URL, data=body, method="POST",
                                         headers={"User-Agent": "rainfall-dashboard-downloader/1.0"})
            with urllib.request.urlopen(req, timeout=180, context=SSL_CTX) as resp, open(part, "wb") as out:
                while chunk := resp.read(1 << 20):
                    out.write(chunk)
            problem = check(part, year)
            if problem.startswith("partial year"):
                part.replace(dest)
                return year, f"PARTIAL ({problem})"
            if problem:
                raise ValueError(problem)
            part.replace(dest)
            return year, f"ok ({dest.stat().st_size / 1e6:.1f} MB)"
        except Exception as exc:
            last_err = f"{exc.__class__.__name__}: {exc}"
            part.unlink(missing_ok=True)
            time.sleep(5 * attempt)
    return year, f"FAILED after {RETRIES} tries: {last_err}"


def main(argv: list[str]) -> int:
    RAW.mkdir(exist_ok=True)
    if argv and argv[0] == "--verify-only":
        bad = 0
        for y in range(FIRST, LAST + 1):
            p = path_for(y)
            msg = "missing" if not p.exists() else (check(p, y) or "ok")
            bad += msg != "ok"
            if msg != "ok":
                print(y, msg, flush=True)
        print(f"verified {LAST - FIRST + 1} years, {bad} not ok")
        return 1 if bad else 0

    first = int(argv[0]) if argv else FIRST
    last = int(argv[1]) if len(argv) > 1 else (first if argv else LAST)
    years = list(range(first, last + 1))
    start, done, results = time.time(), 0, {}
    with ThreadPoolExecutor(WORKERS) as pool:
        for fut in as_completed([pool.submit(fetch, y) for y in years]):
            year, msg = fut.result()
            results[year] = msg
            done += 1
            print(f"[{done:3d}/{len(years)}] {year}: {msg}  ({time.time() - start:.0f}s)", flush=True)

    failed = [y for y, m in results.items() if m.startswith("FAILED")]
    partial = [y for y, m in results.items() if m.startswith("PARTIAL")]
    total_mb = sum(path_for(y).stat().st_size for y in years if path_for(y).exists()) / 1e6
    print(f"\nDone in {(time.time() - start) / 60:.1f} min: {len(years) - len(failed)} of {len(years)} "
          f"years on disk ({total_mb:,.0f} MB). Failed: {failed or 'none'}. Partial: {partial or 'none'}.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

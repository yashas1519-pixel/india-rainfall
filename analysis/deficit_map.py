"""Map of grid cells whose 2025 annual rainfall is >=20% below their 100-year mean (1925-2024).

Usage: python3 -I analysis/deficit_map.py [data_dir] [year]
Writes analysis/deficit_map_<year>.html (self-contained, canvas-drawn).
"""
import gzip, json, sys
from pathlib import Path
import numpy as np

LAT0, LON0, STEP, NLAT, NLON = 6.5, 66.5, 0.25, 129, 135
FIRST_YEAR, MISSING = 1901, 65535

data = Path(sys.argv[1] if len(sys.argv) > 1 else "data/v2025")
year = int(sys.argv[2]) if len(sys.argv) > 2 else 2025
base = (year - 100, year - 1)

load = lambda p, dt: np.frombuffer(gzip.decompress((data / p).read_bytes()), dt)
grid = load("grid.bin", "<i2")
n = int(grid.max()) + 1
annual = load("maps/annual.bin", "<u2").reshape(-1, n).astype(float)
annual[annual == MISSING] = np.nan

mean = np.nanmean(annual[base[0] - FIRST_YEAR: base[1] - FIRST_YEAR + 1], axis=0)
this = annual[year - FIRST_YEAR]
dep = (this - mean) / mean * 100

land = np.flatnonzero(grid >= 0)
cells = []
for g in land:
    i = grid[g]
    # <100 mm/yr means are 10 edge cells in the northeast with near-empty data (means of 9-24 mm), not real deserts
    if np.isnan(dep[i]) or mean[i] < 100:
        continue
    cells.append([round(LAT0 + (g // NLON) * STEP, 2), round(LON0 + (g % NLON) * STEP, 2),
                  round(float(dep[i]), 1), int(this[i]), int(round(mean[i]))])

valid = np.array([c[2] for c in cells])
low = int((valid <= -20).sum())
summary = f"{low} of {len(cells)} cells ({low / len(cells):.1%}) had {year} rainfall ≥20% below the {base[0]}–{base[1]} mean"
print(summary)
for lo, hi, name in [(-100, -60, "≤ -60% (large deficit)"), (-60, -20, "-60% to -20% (deficient)")]:
    print(f"  {name}: {int(((valid > lo) & (valid <= hi)).sum() if lo > -100 else (valid <= hi).sum())}")

html = (Path(__file__).parent / "deficit_map_template.html").read_text()
out = Path(__file__).parent / f"deficit_map_{year}.html"
out.write_text(html.replace("__DATA__", json.dumps(cells)).replace("__YEAR__", str(year))
               .replace("__BASE__", f"{base[0]}–{base[1]}").replace("__SUMMARY__", summary))
print("wrote", out)

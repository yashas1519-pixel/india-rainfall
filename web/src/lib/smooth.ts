// Smooth map rendering: bilinear interpolation of a 0.25° grid field, coloured per pixel by category, so class
// edges follow smooth contour-like curves instead of square cells. Pure functions (no DOM), unit-tested.

export type RGBA = [number, number, number, number];

/** '#rrggbb' or 'rgba(r, g, b, a)' -> [r, g, b, a 0..255]. */
export function parseColor(css: string): RGBA {
  if (css.startsWith('#')) {
    const n = parseInt(css.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`colour: ${css}`);
  const [r, g, b, a = '1'] = m[1].split(',').map((s) => s.trim());
  return [+r, +g, +b, Math.round(+a * 255)];
}

/**
 * Fill NaN cells that touch valid ones with the mean of their valid 8-neighbours, `passes` times, so the
 * interpolated field reaches the coastline and border instead of stopping half a cell short. Only cells where
 * `fillable[k]` is 1 are filled (cells outside the data grid): a land cell without data for the period stays empty.
 */
export function dilate(field: Float32Array, nlat: number, nlon: number, passes = 2, fillable?: Uint8Array): Float32Array {
  let cur = field;
  for (let p = 0; p < passes; p++) {
    const next = cur.slice();
    for (let r = 0; r < nlat; r++) {
      for (let c = 0; c < nlon; c++) {
        const k = r * nlon + c;
        if (!Number.isNaN(cur[k]) || (fillable && !fillable[k])) continue;
        let s = 0, n = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= nlat) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc;
            if (cc < 0 || cc >= nlon || (dr === 0 && dc === 0)) continue;
            const v = cur[rr * nlon + cc];
            if (!Number.isNaN(v)) { s += v; n++; }
          }
        }
        if (n) next[k] = s / n;
      }
    }
    cur = next;
  }
  return cur;
}

/**
 * Value at fractional grid position (col, row) where integers are cell centres. Bilinear over the 4 surrounding
 * cells, using only the valid ones (weights renormalised); NaN when none is valid.
 */
export function bilinear(field: Float32Array, nlat: number, nlon: number, col: number, row: number): number {
  const c = Math.floor(col), r = Math.floor(row), fc = col - c, fr = row - r;
  let s = 0, w = 0;
  for (let dr = 0; dr <= 1; dr++) {
    const rr = r + dr;
    if (rr < 0 || rr >= nlat) continue;
    const wr = dr ? fr : 1 - fr;
    for (let dc = 0; dc <= 1; dc++) {
      const cc = c + dc;
      if (cc < 0 || cc >= nlon) continue;
      const v = field[rr * nlon + cc];
      if (Number.isNaN(v)) continue;
      const wt = wr * (dc ? fc : 1 - fc);
      s += v * wt;
      w += wt;
    }
  }
  return w > 1e-6 ? s / w : NaN;
}

/** Raster pixel -> fractional grid position: col = col0 + (x + 0.5) * dcol, row = row0 + (y + 0.5) * drow. */
export interface GridAffine {
  col0: number;
  dcol: number;
  row0: number;
  drow: number;
}

/**
 * Paint a w x h RGBA raster; `colorOf(value)` gives each pixel's colour (null = transparent). Pixels whose nearest
 * cell is marked in `blank` stay transparent (land cells with no data: never coloured from their neighbours).
 */
export function rasterize(
  field: Float32Array, nlat: number, nlon: number, w: number, h: number,
  at: GridAffine, colorOf: (v: number) => RGBA | null, blank?: Uint8Array,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = at.row0 + (y + 0.5) * at.drow;
    const rr = Math.round(row);
    for (let x = 0; x < w; x++) {
      const col = at.col0 + (x + 0.5) * at.dcol;
      if (blank) {
        const cc = Math.round(col);
        if (rr >= 0 && rr < nlat && cc >= 0 && cc < nlon && blank[rr * nlon + cc]) continue;
      }
      const v = bilinear(field, nlat, nlon, col, row);
      if (Number.isNaN(v)) continue;
      const rgba = colorOf(v);
      if (!rgba) continue;
      const o = (y * w + x) * 4;
      out[o] = rgba[0]; out[o + 1] = rgba[1]; out[o + 2] = rgba[2]; out[o + 3] = rgba[3];
    }
  }
  return out;
}

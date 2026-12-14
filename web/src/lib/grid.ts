// Grid geometry: lat/lon <-> (row, col) <-> cellId. Pure, unit-tested.

export interface GridSpec {
  lat0: number;
  lon0: number;
  step: number;
  nlat: number;
  nlon: number;
}

export interface Grid {
  spec: GridSpec;
  /** [nlat * nlon] -> cellId or -1 */
  index: Int16Array;
  /** per cellId */
  rowOf: Int16Array;
  colOf: Int16Array;
  nCells: number;
}

export function buildGrid(spec: GridSpec, index: Int16Array): Grid {
  let n = 0;
  for (let i = 0; i < index.length; i++) if (index[i] >= 0) n = Math.max(n, index[i] + 1);
  const rowOf = new Int16Array(n), colOf = new Int16Array(n);
  for (let r = 0; r < spec.nlat; r++)
    for (let c = 0; c < spec.nlon; c++) {
      const id = index[r * spec.nlon + c];
      if (id >= 0) { rowOf[id] = r; colOf[id] = c; }
    }
  return { spec, index, rowOf, colOf, nCells: n };
}

export const cellLat = (g: Grid, id: number) => g.spec.lat0 + g.rowOf[id] * g.spec.step;
export const cellLon = (g: Grid, id: number) => g.spec.lon0 + g.colOf[id] * g.spec.step;

/** Cell file key, e.g. "18.50_73.75". */
export const cellKey = (g: Grid, id: number) => `${cellLat(g, id).toFixed(2)}_${cellLon(g, id).toFixed(2)}`;

const RAD = Math.PI / 180;
/** Great-circle distance in km. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Snap a location to a land cell (FORMAT.md): the cell under the point if it has data,
 * otherwise the nearest land cell (great-circle) within `radius` cells. null if none.
 */
export function locate(g: Grid, lat: number, lon: number, radius = 3): number | null {
  const { lat0, lon0, step, nlat, nlon } = g.spec;
  const row = Math.round((lat - lat0) / step);
  const col = Math.round((lon - lon0) / step);
  if (row >= 0 && row < nlat && col >= 0 && col < nlon) {
    const id = g.index[row * nlon + col];
    if (id >= 0) return id;
  }
  let best: number | null = null, bestD = Infinity;
  for (let r = row - radius; r <= row + radius; r++) {
    if (r < 0 || r >= nlat) continue;
    for (let c = col - radius; c <= col + radius; c++) {
      if (c < 0 || c >= nlon) continue;
      const id = g.index[r * nlon + c];
      if (id < 0) continue;
      const d = haversineKm(lat, lon, lat0 + r * step, lon0 + c * step);
      if (d < bestD) { bestD = d; best = id; }
    }
  }
  return best;
}

/** Cell under a lat/lon with no snapping (for map hover), or null. */
export function cellAt(g: Grid, lat: number, lon: number): number | null {
  const { lat0, lon0, step, nlat, nlon } = g.spec;
  const row = Math.round((lat - lat0) / step), col = Math.round((lon - lon0) / step);
  if (row < 0 || row >= nlat || col < 0 || col >= nlon) return null;
  const id = g.index[row * nlon + col];
  return id >= 0 ? id : null;
}

/** Parse "18.52, 73.86", "18.52N 73.86E", "18.52 73.86". Returns null if not a plausible India-area pair. */
export function parseLatLon(q: string): { lat: number; lon: number } | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i.exec(q);
  if (!m) return null;
  let lat = parseFloat(m[1]), lon = parseFloat(m[3]);
  if (m[2]?.toUpperCase() === 'S') lat = -lat;
  if (m[4]?.toUpperCase() === 'W') lon = -lon;
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
  return { lat, lon };
}

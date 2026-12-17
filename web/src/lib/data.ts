// Data layer: loads shards from /data/v2025 (see pipeline/FORMAT.md), gunzips them in the
// browser, caches decoded arrays in an LRU, dedupes in-flight requests, and exposes
// the per-location statistics the UI needs. All maths lives in domain.ts.

import { buildGrid, cellKey, locate, type Grid, type GridSpec } from './grid';
import { KIND_LABEL, indexEntry, type Indexed, type PlaceEntry } from './places';
import { cleanIndex, findRegion, isPlaceholder, regionCells, type RegionIndex, type RegionInfo, type RegionKey } from './regions';
import {
  annualTotals, cellMeans, dateFromIndex, MEAN_YEARS, meanWindow, MISSING, daysInMonth, departureCategory, departurePct, monthStats,
  monthlyTotals, normalsFromSeries, valueAt, yearStats, type Departure, type Series,
} from './domain';

export const DATA_VERSION = 'v2025';

export interface Meta {
  version: string;
  start: string;
  end: string;
  n_days: number;
  first_year: number;
  last_year: number;
  grid: GridSpec;
  n_cells: number;
  daily_scale: number;
  missing: number;
  years_present: number[];
  years_partial: Record<string, number>;
  normal_period: [number, number];
  normal_years_used: number[];
  has_regions: boolean;
  has_places: boolean;
  /** maps/rainy_days.bin and regions/rainy_days.bin exist (pipeline/build_rainy_days.py) */
  has_rainy_days?: boolean;
  built_at: string;
  source: string;
  citation: string;
}

export class NotFoundError extends Error {}

const baseUrl = () => new URL(`data/${DATA_VERSION}/`, document.baseURI);

// ---------------------------------------------------------------- fetch + gunzip + LRU

/** Decoded-bytes LRU. Map iteration order = recency (oldest first). */
class LRU {
  private map = new Map<string, ArrayBuffer>();
  private bytes = 0;
  constructor(private maxBytes: number) {}
  get(k: string) {
    const v = this.map.get(k);
    if (v) { this.map.delete(k); this.map.set(k, v); }
    return v;
  }
  set(k: string, v: ArrayBuffer) {
    const old = this.map.get(k);
    if (old) { this.bytes -= old.byteLength; this.map.delete(k); }
    this.map.set(k, v);
    this.bytes += v.byteLength;
    for (const [key, val] of this.map) {
      if (this.bytes <= this.maxBytes || this.map.size <= 1) break;
      this.map.delete(key);
      this.bytes -= val.byteLength;
    }
  }
}

const cache = new LRU(64 * 1024 * 1024);
const inflight = new Map<string, Promise<ArrayBuffer>>();

async function gunzipIfNeeded(raw: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
  // Our shards are gzip inside. If a host already stripped it (or sent it uncompressed), use as-is.
  if (b[0] !== 0x1f || b[1] !== 0x8b) return raw;
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/** Fetch a shard path (relative to the data root), decoded. Cached + deduplicated. */
export function fetchBin(path: string): Promise<ArrayBuffer> {
  const hit = cache.get(path);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(path);
  if (pending) return pending;
  const p = (async () => {
    const res = await fetch(new URL(path, baseUrl()));
    if (res.status === 404) throw new NotFoundError(path);
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    const buf = await gunzipIfNeeded(await res.arrayBuffer());
    cache.set(path, buf);
    return buf;
  })();
  inflight.set(path, p);
  p.then(() => inflight.delete(path), () => inflight.delete(path));
  return p;
}

/** Fire-and-forget warm-up of the cache. */
export function prefetch(path: string) {
  fetchBin(path).catch(() => {});
}

// ---------------------------------------------------------------- startup: meta + grid

export let meta: Meta;
export let grid: Grid;
let yearsPresent = new Set<number>();

export async function init(): Promise<void> {
  const [m, g] = await Promise.all([
    fetch(new URL('meta.json', baseUrl())).then((r) => {
      if (!r.ok) throw new Error(`meta.json: HTTP ${r.status}`);
      return r.json() as Promise<Meta>;
    }),
    fetchBin('grid.bin'),
  ]);
  meta = m;
  grid = buildGrid(m.grid, new Int16Array(g));
  yearsPresent = new Set(m.years_present);
  await loadRegions();
}

export const hasYear = (y: number) => yearsPresent.has(y);
export const latestYear = () => meta.years_present[meta.years_present.length - 1];
/** Last day index with data (accounts for a partial final year). */
export function lastDataDay(): number {
  const y = latestYear();
  const partial = meta.years_partial?.[String(y)];
  const start = Date.UTC(y, 0, 1);
  const days = partial ?? (Date.UTC(y + 1, 0, 1) - start) / 86_400_000;
  return Math.round((start - Date.UTC(1901, 0, 1)) / 86_400_000) + days - 1;
}

export const locateCell = (lat: number, lon: number) => locate(grid, lat, lon);

// ---------------------------------------------------------------- shard loaders

export const cellPath = (id: number) => `cells/${cellKey(grid, id)}.bin`;
export const loadCell = async (id: number): Promise<Series> => new Uint16Array(await fetchBin(cellPath(id)));
export const prefetchCell = (id: number | null) => { if (id != null && grid) prefetch(cellPath(id)); };

export const loadIndia = async (): Promise<Series> => new Uint16Array(await fetchBin('regions/india.bin'));

const pad2 = (n: number) => String(n).padStart(2, '0');
/** All cells for one day: Uint16 tenths of mm, length n_cells. */
export async function loadDayMap(day: number): Promise<Uint16Array> {
  const { y, m, d } = dateFromIndex(day);
  const all = new Uint16Array(await fetchBin(`maps/daily/${y}-${pad2(m)}.bin`));
  const n = meta.n_cells;
  if (all.length < daysInMonth(y, m) * n) throw new Error('daily map: unexpected size');
  return all.subarray((d - 1) * n, d * n);
}
/** All cells' total for one month: whole mm. */
export async function loadMonthMap(y: number, m: number): Promise<Uint16Array> {
  const all = new Uint16Array(await fetchBin(`maps/monthly/${y}.bin`));
  const n = meta.n_cells;
  return all.subarray((m - 1) * n, m * n);
}
/** All cells' annual total: whole mm. */
export async function loadYearMap(y: number): Promise<Uint16Array> {
  const all = new Uint16Array(await fetchBin('maps/annual.bin'));
  const n = meta.n_cells, k = y - meta.first_year;
  if ((k + 1) * n > all.length) throw new NotFoundError(`annual ${y}`);
  return all.subarray(k * n, (k + 1) * n);
}

/** All cells' rainy days (days with at least 2.5 mm) in year `y`: whole days, 65535 = a day missing. */
export async function loadRainyDaysMap(y: number): Promise<Uint16Array> {
  const all = new Uint16Array(await fetchBin('maps/rainy_days.bin'));
  const n = meta.n_cells, k = y - meta.first_year;
  if (k < 0 || (k + 1) * n > all.length) throw new NotFoundError(`rainy days ${y}`);
  return all.subarray(k * n, (k + 1) * n);
}

let rainyRegionsP: Promise<Uint16Array> | null = null;
/** regions/rainy_days.bin: [India, states…, districts…] x years, tenths of a day (65535 = no value). */
export function loadRainyRegions(): Promise<Uint16Array> {
  if (!rainyRegionsP) {
    rainyRegionsP = fetchBin('regions/rainy_days.bin').then((b) => new Uint16Array(b));
    rainyRegionsP.catch(() => (rainyRegionsP = null)); // retry on a later visit
  }
  return rainyRegionsP;
}
/**
 * Average rainy days per year (index 0 = first_year) for All India (key null), a state or a district: the
 * area-weighted mean of its cells' counts, as in pipeline/build_rainy_days.py. Null if the unit is unknown.
 */
export function rainyDaysOf(all: Uint16Array, key: RegionKey | null): (number | null)[] | null {
  const ny = meta.last_year - meta.first_year + 1;
  let u = 0;
  if (key) {
    const idx = regionIndex;
    if (!idx) return null;
    const k = key.kind === 'state' ? idx.states.findIndex((s) => s.code === key.code) : idx.districts.findIndex((d) => d.code === key.code);
    if (k < 0) return null;
    u = key.kind === 'state' ? 1 + k : 1 + idx.states.length + k;
  }
  if ((u + 1) * ny > all.length) return null;
  return Array.from(all.subarray(u * ny, (u + 1) * ny), (v) => (v === MISSING ? null : v / 10));
}

/** Comparison window for year `y` on the "vs mean" map: the 100 years before it, or null before 2001. */
export const meanPeriod = (y: number) => meanWindow(y, meta.first_year);

const annualMeans = new Map<number, Promise<Float32Array>>();
/** Every cell's mean annual total (mm) over the 100 years before `y`, from maps/annual.bin (memoised per year). */
export function loadAnnualMean(y: number): Promise<Float32Array> {
  const per = meanPeriod(y);
  if (!per) return Promise.reject(new NotFoundError(`no ${MEAN_YEARS} years before ${y}`));
  let p = annualMeans.get(y);
  if (!p) {
    p = fetchBin('maps/annual.bin').then((b) =>
      cellMeans(new Uint16Array(b), meta.n_cells, per[0] - meta.first_year, per[1] - meta.first_year),
    );
    p.catch(() => annualMeans.delete(y)); // let a later visit retry
    annualMeans.set(y, p);
  }
  return p;
}

/** India's outline and internal state lines (flat [lon, lat, ...] arrays), from pipeline/build_boundaries.py. */
export interface Boundaries {
  source: string;
  outline: number[][];
  states: number[][];
}
let boundariesP: Promise<Boundaries | null> | null = null;
/** Boundary lines ship with the app (web/public/geo); null if they can't be loaded (the map then draws without them). */
export function loadBoundaries(): Promise<Boundaries | null> {
  boundariesP ??= fetch(import.meta.env.BASE_URL + 'geo/india-boundaries.json')
    .then((r) => (r.ok ? (r.json() as Promise<Boundaries>) : null))
    .then((b) => (b && Array.isArray(b.outline) && Array.isArray(b.states) ? b : null))
    .catch(() => null) // network error, or not JSON (e.g. an HTML error page)
    .then((b) => {
      if (!b) boundariesP = null; // retry on a later visit
      return b;
    });
  return boundariesP;
}

/** One state's Survey of India outline and its district lines (web/public/geo/states/{code}.json). */
export interface StateGeo {
  code: string;
  name: string;
  bbox: [number, number, number, number];
  outline: number[][];
  districts: number[][];
}
const stateGeoP = new Map<string, Promise<StateGeo | null>>();
export function loadStateGeo(code: string): Promise<StateGeo | null> {
  let p = stateGeoP.get(code);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}geo/states/${encodeURIComponent(code)}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<StateGeo>) : null))
      .then((g) => (g && Array.isArray(g.outline) ? g : null))
      .catch(() => null)
      .then((g) => {
        if (!g) stateGeoP.delete(code); // retry later
        return g;
      });
    stateGeoP.set(code, p);
  }
  return p;
}

/** States the Map can zoom to: those with IMD grid cells, by name. */
export const mapStates = () =>
  (regionIndex?.states ?? []).filter((s) => s.cells > 0).slice().sort((a, b) => a.name.localeCompare(b.name));

let normalsP: Promise<Float32Array | null> | null = null;
/** maps/normals.bin, or null if not built (then the caller falls back to the series' own 1971–2020). */
export function loadNormals(): Promise<Float32Array | null> {
  normalsP ??= fetchBin('maps/normals.bin').then(
    (b) => new Float32Array(b),
    () => null,
  );
  return normalsP;
}

// ---------------------------------------------------------------- per-location stats

/** Monthly normals (mm) for a cell: maps/normals.bin first, else the cell's own normal-period data. */
export async function cellNormals(id: number, s: Series): Promise<(number | null)[]> {
  const nb = await loadNormals();
  if (nb && nb.length >= 12 * meta.n_cells) {
    const out = Array.from({ length: 12 }, (_, m) => {
      const v = nb[m * meta.n_cells + id];
      return Number.isFinite(v) ? v : null;
    });
    if (out.some((v) => v != null)) return out;
  }
  return seriesNormals(s);
}

export const seriesNormals = (s: Series) => normalsFromSeries(s, meta.normal_period[0], meta.normal_period[1]);

export interface DayView {
  mm: number | null;
  week: { day: number; mm: number | null }[];
  month: {
    total: number | null;
    present: number;
    rainyDays: number;
    heavyDays: number;
    maxMm: number | null;
    maxDay: number | null;
    normal: number | null;
    pct: number | null;
    category: Departure | null;
  };
  year: { total: number | null; rainyDays: number; heavyDays: number; maxMm: number | null; maxDay: number | null };
}

/** Everything the Overview needs about one day at one place, from its daily series. */
export function dayView(s: Series, day: number, normals: (number | null)[]): DayView {
  const { y, m } = dateFromIndex(day);
  const ms = monthStats(s, y, m);
  const ys = yearStats(s, y);
  const normal = normals[m - 1] ?? null;
  const pct = ms.total != null ? departurePct(ms.total, normal) : null;
  return {
    mm: valueAt(s, day),
    week: Array.from({ length: 7 }, (_, k) => ({ day: day - 3 + k, mm: valueAt(s, day - 3 + k) })),
    month: { ...ms, normal, pct, category: pct != null ? departureCategory(pct) : null },
    year: ys,
  };
}

/** Wettest day (index) of a year in a series, or null if no data. */
export function wettestDay(s: Series, y: number): number | null {
  return yearStats(s, y).maxDay;
}

export { annualTotals, monthlyTotals };

// ---------------------------------------------------------------- phase 2: regions (meta.has_regions)

export let regionIndex: RegionIndex | null = null;
export let cellRegion: Int16Array | null = null;

async function fetchJson<T>(path: string): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await fetchBin(path))) as T;
}

/** Loaded during init when has_regions: index.json (~20 KB gz) + cell_region.bin (~10 KB gz). */
async function loadRegions(): Promise<void> {
  if (!meta.has_regions) return;
  try {
    const [idx, cr] = await Promise.all([fetchJson<RegionIndex>('regions/index.json'), fetchBin('regions/cell_region.bin')]);
    regionIndex = cleanIndex(idx);
    cellRegion = new Int16Array(cr);
  } catch (e) {
    console.warn('regions unavailable', e);
    regionIndex = null;
    cellRegion = null;
  }
}

export const resolveRegion = (key: RegionKey): RegionInfo | null => (regionIndex ? findRegion(regionIndex, key) : null);

/** District code for a places-entry districtIdx (null if unknown or the placeholder district). */
export function districtCodeAt(idx: number): string | null {
  const d = idx >= 0 ? regionIndex?.districts[idx] : undefined;
  return d && !isPlaceholder(d) ? d.code : null;
}

/** District and state containing a cell (largest area share); nulls when regions aren't built. */
export function regionsForCell(id: number): { state: RegionInfo | null; district: RegionInfo | null } {
  if (!regionIndex || !cellRegion) return { state: null, district: null };
  const si = cellRegion[id * 2], di = cellRegion[id * 2 + 1];
  const st = si >= 0 ? regionIndex.states[si] : undefined;
  const d0 = di >= 0 ? regionIndex.districts[di] : undefined;
  const dt = d0 && !isPlaceholder(d0) ? d0 : undefined; // placeholder district: show "—", keep the state
  return {
    state: st ? { kind: 'state', idx: si, ref: st, state: st } : null,
    district: dt ? { kind: 'district', idx: di, ref: dt, state: regionIndex.states[dt.state] ?? null } : null,
  };
}

export const regionPath = (r: RegionKey) => `regions/${r.kind}/${encodeURIComponent(r.code)}.bin`;
export const loadRegion = async (r: RegionKey): Promise<Series> => new Uint16Array(await fetchBin(regionPath(r)));
export const prefetchRegion = (r: RegionKey) => prefetch(regionPath(r));

const cellsCache = new Map<string, number[]>();
/** Cell ids of a region (from cell_region.bin), cached. */
export function cellsOf(r: RegionInfo): number[] {
  if (!cellRegion) return [];
  const k = `${r.kind}:${r.idx}`;
  let v = cellsCache.get(k);
  if (!v) cellsCache.set(k, (v = regionCells(cellRegion, r.kind, r.idx)));
  return v;
}

// ---------------------------------------------------------------- phase 2: places (meta.has_places)

let topP: Promise<Indexed[]> | null = null;
/** places/top.json: every town/city, population-sorted, pre-normalised for in-memory matching. */
export function loadTopPlaces(): Promise<Indexed[]> {
  topP ??= fetchJson<{ entries: PlaceEntry[] }>('places/top.json').then(
    (j) => j.entries.map(indexEntry),
    (e) => {
      topP = null; // allow a retry later
      throw e;
    },
  );
  return topP;
}

let keysP: Promise<Set<string>> | null = null;
export function loadPlaceKeys(): Promise<Set<string>> {
  keysP ??= fetchJson<{ keys: string[] }>('places/keys.json').then(
    (j) => new Set(j.keys),
    (e) => {
      keysP = null;
      throw e;
    },
  );
  return keysP;
}

const shardIdx = new Map<string, Indexed[]>();
/** places/p/{key}.json, indexed once per key (the raw bytes are LRU-cached by fetchBin). */
export async function loadPlaceShard(key: string): Promise<Indexed[]> {
  const hit = shardIdx.get(key);
  if (hit) return hit;
  const j = await fetchJson<{ entries: PlaceEntry[] }>(`places/p/${encodeURIComponent(key)}.json`);
  // a few shards hold ~12k entries: index them in slices, yielding so typing never stalls
  const v: Indexed[] = [];
  for (let i = 0; i < j.entries.length; i += 1500) {
    for (const e of j.entries.slice(i, i + 1500)) v.push(indexEntry(e));
    if (i + 1500 < j.entries.length) await new Promise((r) => setTimeout(r, 0));
  }
  if (shardIdx.size > 40) shardIdx.delete(shardIdx.keys().next().value!);
  shardIdx.set(key, v);
  return v;
}

/** "Village · Pune district, Maharashtra" */
export function placeSubtitle(e: PlaceEntry): string {
  const kind = e[7] === 0 && e[6] >= 100_000 ? 'City' : (KIND_LABEL[e[7]] ?? 'Place');
  const st = regionIndex?.states[e[4]]?.name;
  const dr = regionIndex?.districts[e[5]];
  const di = dr && !isPlaceholder(dr) ? dr.name : undefined;
  const where = [di ? `${di} district` : '', st ?? ''].filter(Boolean).join(', ');
  return where ? `${kind} · ${where}` : kind;
}

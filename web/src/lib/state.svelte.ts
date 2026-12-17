// App state (Svelte 5 runes): place, date, view; URL sync with back/forward; localStorage.

import { cityAt } from './cities';
import * as data from './data';
import { parseISODate, toISODate } from './domain';
import type { Series } from './domain';
import { formatRegionParam, parseRegionParam, regionSubtitle, regionTitle, sameRegion, type RegionInfo, type RegionKey } from './regions';

export type View = 'overview' | 'trends' | 'map' | 'calendar' | 'about';
export const VIEWS: View[] = ['overview', 'trends', 'map', 'calendar', 'about'];

/**
 * The selection. A place/cell has lat/lon (+ optional name). A region selection also carries
 * `region`; its lat/lon is the region's centre (used only as a fallback position).
 */
export interface Place {
  lat: number;
  lon: number;
  name: string | null; // null -> shown as "lat, lon"
  region?: RegionKey | null;
  /** District code of a searched place (GeoNames point-in-polygon). Its grid cell can lie mostly in a
   *  neighbouring district (Mumbai's cell is mostly Raigad), so the cards prefer this when known. */
  district?: string | null;
}

const LS_LAST = 'rain.last.v1';
const LS_SAVED = 'rain.saved.v1';
const DEFAULT_PLACE: Place = { lat: 19.076, lon: 72.8777, name: 'Mumbai', district: 'MH-mumbai-suburban' };

function readLS<T>(k: string): T | null {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function writeLS(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* private mode / quota: ignore */
  }
}

const round4 = (x: number) => Math.round(x * 1e4) / 1e4;
export function placeLabel(p: Place): string {
  if (p.region) {
    const r = data.resolveRegion(p.region);
    return r ? regionTitle(r) : (p.name ?? p.region.code);
  }
  return p.name ?? `${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`;
}
const samePlace = (a: Place, b: Place) =>
  a.region || b.region ? sameRegion(a.region, b.region) : Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4;

/** Build a region selection from its info (centre as lat/lon). */
export const regionPlace = (r: RegionInfo): Place => ({
  lat: r.ref.center?.[1] ?? 0,
  lon: r.ref.center?.[0] ?? 0,
  name: regionTitle(r),
  region: { kind: r.kind, code: r.ref.code },
});

export type MapMode = 'day' | 'month' | 'year';
/** Year mode: annual totals, their departure from the 100 years before, or the number of rainy days. */
export type MapShow = 'total' | 'mean' | 'rainy';
/** `?map=` values: the Map view's period, plus Year compared with the 100 years before it, and Year's rainy days. */
const MAP_PARAMS = ['month', 'year', 'year-vs-mean', 'rainy-days'] as const;
const SHOW_PARAM: Record<MapShow, (typeof MAP_PARAMS)[number]> = { total: 'year', mean: 'year-vs-mean', rainy: 'rainy-days' };

class AppState {
  place = $state<Place>(DEFAULT_PLACE);
  day = $state(0);
  view = $state<View>('overview');
  /** Map view: period, and in Year mode totals or the departure from the 100 years before (kept in the URL). */
  mapMode = $state<MapMode>('day');
  mapShow = $state<MapShow>('total');
  /** Smooth shading between grid points (default) or the raw 27 km grid squares (?style=grid). */
  mapStyle = $state<'smooth' | 'grid'>('smooth');
  /** Map zoomed to one state (?area=KA), or all India (null). */
  mapArea = $state<string | null>(null);
  saved = $state<Place[]>(readLS<Place[]>(LS_SAVED) ?? []);
  /** UI overlays */
  searchOpen = $state(false);
  dateOpen = $state(false);
  /** guided tour (lazy chunk) and the "New here?" toast for first visits via shared links */
  tourOpen = $state(false);
  tourToast = $state(false);

  startTour() {
    this.searchOpen = false;
    this.dateOpen = false;
    this.tourToast = false;
    if (this.view !== 'overview') this.view = 'overview';
    this.tourOpen = true;
  }

  get isSaved() {
    return this.saved.some((s) => samePlace(s, this.place));
  }

  setPlace(p: Place) {
    if (p.region) {
      this.place = { lat: round4(p.lat), lon: round4(p.lon), name: p.name, region: { ...p.region } };
      return;
    }
    const city = cityAt(p.lat, p.lon);
    const name = p.name ?? this.nameFor(p.lat, p.lon);
    // a known city's own district, unless this is a differently named place at the same spot
    const district = p.district ?? (city && (name == null || name === city.name) ? (city.district ?? null) : null);
    this.place = { lat: round4(p.lat), lon: round4(p.lon), name, district };
  }
  selectRegion(r: RegionInfo) {
    this.setPlace(regionPlace(r));
  }
  setDay(d: number) {
    this.day = Math.max(0, Math.min(data.meta.n_days - 1, Math.round(d)));
  }
  step(n: number) {
    this.setDay(this.day + n);
  }
  toggleSave() {
    if (this.isSaved) this.saved = this.saved.filter((s) => !samePlace(s, this.place));
    else this.saved = [...this.saved, { ...this.place, name: placeLabel(this.place) }].slice(-8);
    writeLS(LS_SAVED, this.saved);
  }
  removeSaved(p: Place) {
    this.saved = this.saved.filter((s) => !samePlace(s, p));
    writeLS(LS_SAVED, this.saved);
  }
  nameFor(lat: number, lon: number): string | null {
    const p = { lat: round4(lat), lon: round4(lon), name: null };
    return this.saved.find((s) => !s.region && samePlace(s, p))?.name ?? cityAt(lat, lon)?.name ?? null;
  }

  // ------------------------------------------------------------ URL <-> state

  query(): string {
    const q = new URLSearchParams();
    if (this.place.region) q.set('region', formatRegionParam(this.place.region));
    else {
      q.set('lat', String(this.place.lat));
      q.set('lon', String(this.place.lon));
      // keep a searched name across reloads/shares when it isn't recoverable from the city list
      if (this.place.name && cityAt(this.place.lat, this.place.lon)?.name !== this.place.name) q.set('name', this.place.name);
      if (this.place.district) q.set('dist', this.place.district);
    }
    q.set('date', toISODate(this.day));
    if (this.view !== 'overview') q.set('view', this.view);
    if (this.view === 'map' && this.mapMode !== 'day') q.set('map', this.mapMode === 'year' ? SHOW_PARAM[this.mapShow] : this.mapMode);
    if (this.view === 'map' && this.mapStyle === 'grid') q.set('style', 'grid');
    if (this.view === 'map' && this.mapArea) q.set('area', this.mapArea);
    return '?' + q.toString().replace(/%3A/g, ':');
  }

  /** Apply URL params; returns which were present. */
  applyUrl(search = location.search): { place: boolean; date: boolean } {
    const q = new URLSearchParams(search);
    const region = parseRegionParam(q.get('region'));
    const lat = parseFloat(q.get('lat') ?? ''), lon = parseFloat(q.get('lon') ?? '');
    const hasLatLon = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    const info = region ? data.resolveRegion(region) : null;
    let hasPlace = false;
    if (info) {
      this.setPlace(regionPlace(info));
      hasPlace = true;
    } else if (region && !data.meta?.has_regions && !hasLatLon) {
      // a region link opened on a build without regions: keep the key so the UI can say so
      this.setPlace({ lat: 0, lon: 0, name: null, region });
      hasPlace = true;
    } else if (hasLatLon) {
      const name = (q.get('name') ?? '').trim().slice(0, 80) || null;
      const dist = (q.get('dist') ?? '').trim().slice(0, 80) || null;
      this.setPlace({ lat, lon, name, district: dist });
      hasPlace = true;
    }
    const d = parseISODate(q.get('date'));
    if (d != null) this.setDay(d);
    const v = q.get('view') as View | null;
    this.view = v && VIEWS.includes(v) ? v : 'overview';
    const mp = q.get('map') as (typeof MAP_PARAMS)[number] | null;
    const known = mp && MAP_PARAMS.includes(mp) ? mp : null;
    this.mapMode = known === 'month' ? 'month' : known ? 'year' : 'day';
    this.mapShow = known === 'year-vs-mean' ? 'mean' : known === 'rainy-days' && data.meta?.has_rainy_days ? 'rainy' : 'total';
    this.mapStyle = q.get('style') === 'grid' ? 'grid' : 'smooth';
    const area = (q.get('area') ?? '').toUpperCase();
    this.mapArea = /^[A-Z]{2}$/.test(area) && data.mapStates().some((s) => s.code === area) ? area : null;
    return { place: hasPlace, date: d != null };
  }

  private lastWrite = 0;
  /** Called from an effect whenever state changes: push (or coalesce rapid steps into replace). */
  syncUrl() {
    const q = this.query();
    if (q === location.search.replace(/%3A/gi, ':')) return;
    const now = performance.now();
    if (now - this.lastWrite < 700 || !location.search) history.replaceState(null, '', q);
    else history.pushState(null, '', q);
    this.lastWrite = now;
    writeLS(LS_LAST, { place: this.place, day: toISODate(this.day) });
  }

  /** Restore: URL first, then last visit; returns true if a date is known (else the caller picks one). */
  restore(): boolean {
    const got = this.applyUrl();
    const last = readLS<{ place: Place; day: string }>(LS_LAST);
    if (!got.place && last?.place) this.setPlace(last.place);
    if (!got.date && last?.day) {
      const d = parseISODate(last.day);
      if (d != null) {
        this.setDay(d);
        return true;
      }
    }
    return got.date;
  }
}

export const app = new AppState();

// ------------------------------------------------------------ selection data (series for the selected place or region)

export type PlaceStatus = 'idle' | 'loading' | 'ready' | 'outside' | 'error';

class PlaceData {
  status = $state<PlaceStatus>('idle');
  /** the cell, when a place/cell is selected */
  cellId = $state<number | null>(null);
  /** the region, when a district/state is selected */
  region = $state.raw<RegionInfo | null>(null);
  /** true when a region has no IMD cells (e.g. island districts) */
  noData = $state(false);
  series = $state.raw<Series | null>(null);
  normals = $state.raw<(number | null)[]>([]);
  error = $state('');
  private token = 0;
  private key = '';

  async load(p: Place) {
    const t = ++this.token;
    if (p.region) return this.loadRegion(p.region, t);
    const id = data.locateCell(p.lat, p.lon);
    if (id == null) {
      this.reset('outside');
      return;
    }
    const key = `cell:${id}`;
    if (key === this.key && this.series) return;
    this.status = 'loading';
    try {
      const s = await data.loadCell(id);
      const n = await data.cellNormals(id, s);
      if (t !== this.token) return;
      Object.assign(this, { key, cellId: id, region: null, noData: false, series: s, normals: n });
      this.status = 'ready';
    } catch (e) {
      if (t !== this.token) return;
      this.fail(e instanceof data.NotFoundError ? 'The data file for this place is not available yet.' : String(e));
    }
  }

  private async loadRegion(rk: RegionKey, t: number) {
    const info = data.resolveRegion(rk);
    if (!info) {
      this.fail(data.meta?.has_regions ? `Unknown region “${rk.code}”.` : 'District and state averages are not available in this build yet.');
      return;
    }
    const key = `${rk.kind}:${rk.code}`;
    if (key === this.key && (this.series || this.noData)) return;
    if (!info.ref.cells) {
      Object.assign(this, { key, cellId: null, region: info, series: null, normals: [] });
      this.noData = true;
      this.error = 'No IMD grid data for this area: it lies outside the 0.25° land grid.';
      this.status = 'error';
      return;
    }
    this.status = 'loading';
    try {
      const s = await data.loadRegion(rk);
      if (t !== this.token) return;
      // per-cell normals.bin doesn't apply: use the region's own complete 1971–2020 months
      Object.assign(this, { key, cellId: null, region: info, noData: false, series: s, normals: data.seriesNormals(s) });
      this.status = 'ready';
    } catch (e) {
      if (t !== this.token) return;
      this.region = info;
      this.fail(e instanceof data.NotFoundError ? 'The averages file for this region is not available yet.' : String(e));
    }
  }

  private reset(status: PlaceStatus) {
    Object.assign(this, { key: '', cellId: null, region: null, noData: false, series: null, normals: [] });
    this.status = status;
  }
  private fail(msg: string) {
    this.key = '';
    this.series = null;
    this.noData = false;
    this.error = msg;
    this.status = 'error';
  }
}

export const placeData = new PlaceData();

/** Title + second line for the current selection (Overview card, Trends header…). */
export function subjectTitle(): { title: string; sub: string } {
  const r = placeData.region && app.place.region ? placeData.region : null;
  if (r) return { title: regionTitle(r), sub: regionSubtitle(r) };
  return { title: placeLabel(app.place), sub: '' };
}

class IndiaData {
  status = $state<'idle' | 'loading' | 'ready' | 'missing'>('idle');
  series = $state.raw<Series | null>(null);
  normals = $state.raw<(number | null)[]>([]);
  async load() {
    if (this.status !== 'idle') return;
    this.status = 'loading';
    try {
      const s = await data.loadIndia();
      this.normals = data.seriesNormals(s);
      this.series = s;
      this.status = 'ready';
    } catch {
      this.status = 'missing';
    }
  }
}
export const india = new IndiaData();

export interface RelatedRegion {
  info: RegionInfo;
  series: Series | null; // null when cells = 0 or the file is missing
}

/**
 * Wider areas for the scale cards: for a cell, its district and state (cell_region.bin);
 * for a district, its state; for a state, nothing (All-India comes from `india`).
 */
class RelatedData {
  status = $state<'off' | 'loading' | 'ready'>('off');
  district = $state.raw<RelatedRegion | null>(null);
  state = $state.raw<RelatedRegion | null>(null);
  private token = 0;
  async load(cellId: number | null, region: RegionInfo | null, placeDistrict: string | null = null) {
    const t = ++this.token;
    if (!data.regionIndex) {
      this.status = 'off';
      return;
    }
    let st: RegionInfo | null = null, di: RegionInfo | null = null;
    const known = !region && placeDistrict ? data.resolveRegion({ kind: 'district', code: placeDistrict }) : null;
    if (region?.kind === 'district') st = region.state ? data.resolveRegion({ kind: 'state', code: region.state.code }) : null;
    else if (known) {
      // a searched place whose own district is known: use it rather than the cell's majority district
      di = known;
      st = known.state ? data.resolveRegion({ kind: 'state', code: known.state.code }) : null;
    } else if (!region && cellId != null) ({ state: st, district: di } = data.regionsForCell(cellId));
    // show names right away; fill series when they arrive
    this.state = st ? { info: st, series: null } : null;
    this.district = di ? { info: di, series: null } : null;
    this.status = 'loading';
    const get = async (r: RegionInfo | null): Promise<RelatedRegion | null> =>
      r ? { info: r, series: r.ref.cells ? await data.loadRegion({ kind: r.kind, code: r.ref.code }).catch(() => null) : null } : null;
    const [s, d] = await Promise.all([get(st), get(di)]);
    if (t !== this.token) return;
    this.state = s;
    this.district = d;
    this.status = 'ready';
  }
}
export const related = new RelatedData();

export { DEFAULT_PLACE };

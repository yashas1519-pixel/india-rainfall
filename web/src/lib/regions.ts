// Phase-2 regions (pipeline/FORMAT.md "Regions"): pure helpers, unit-tested.

export type RegionKind = 'district' | 'state';

export interface RegionKey {
  kind: RegionKind;
  code: string;
}

export interface StateRef {
  code: string;
  name: string;
  center: [number, number]; // [lon, lat]
  bbox: [number, number, number, number];
  cells: number;
}
export interface DistrictRef extends Omit<StateRef, never> {
  state: number; // index into states
}
export interface RegionIndex {
  states: StateRef[];
  districts: DistrictRef[];
  attribution?: string;
}

/** A region resolved against index.json. */
export interface RegionInfo {
  kind: RegionKind;
  idx: number;
  ref: StateRef | DistrictRef;
  state: StateRef | null; // the district's state, or the state itself
}

/** The source has a placeholder district ("DATA NOT AVAILABLE", Gilgit-Baltistan / Aksai Chin). Never shown or listed. */
export const isPlaceholder = (ref: { code: string; name: string }) =>
  /data[\s-]*not[\s-]*available/i.test(ref.name) || /-data-not-available$/i.test(ref.code);

/** Collapse whitespace in names ("North  & Middle Andaman"). */
export function cleanIndex(idx: RegionIndex): RegionIndex {
  for (const r of [...idx.states, ...idx.districts]) r.name = r.name.replace(/\s+/g, ' ').trim();
  return idx;
}

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,80}$/;

/** "district:MH-pune" / "state:MH" -> RegionKey, or null if malformed. */
export function parseRegionParam(s: string | null | undefined): RegionKey | null {
  const m = /^(district|state):(.+)$/.exec((s ?? '').trim());
  if (!m || !CODE_RE.test(m[2])) return null;
  return { kind: m[1] as RegionKind, code: m[2] };
}

export const formatRegionParam = (r: RegionKey) => `${r.kind}:${r.code}`;

export const sameRegion = (a: RegionKey | null | undefined, b: RegionKey | null | undefined) =>
  !!a && !!b && a.kind === b.kind && a.code === b.code;

export function findRegion(index: RegionIndex, key: RegionKey): RegionInfo | null {
  if (key.kind === 'state') {
    const idx = index.states.findIndex((s) => s.code === key.code);
    return idx < 0 ? null : { kind: 'state', idx, ref: index.states[idx], state: index.states[idx] };
  }
  const idx = index.districts.findIndex((d) => d.code === key.code);
  if (idx < 0 || isPlaceholder(index.districts[idx])) return null;
  const ref = index.districts[idx];
  return { kind: 'district', idx, ref, state: index.states[ref.state] ?? null };
}

/** Display name: "Pune district" / "Maharashtra". */
export const regionTitle = (r: RegionInfo) => (r.kind === 'district' ? `${r.ref.name} district` : r.ref.name);
/** Second line: the district's state, or "State average". */
export const regionSubtitle = (r: RegionInfo) => (r.kind === 'district' ? (r.state?.name ?? '') : 'State average');

/** Cell ids belonging to a region per cell_region.bin ([n_cells × 2] = state, district). */
export function regionCells(cellRegion: Int16Array, kind: RegionKind, idx: number): number[] {
  const out: number[] = [];
  const off = kind === 'state' ? 0 : 1;
  for (let c = 0, n = cellRegion.length / 2; c < n; c++) if (cellRegion[c * 2 + off] === idx) out.push(c);
  return out;
}

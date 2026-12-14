// Phase-2 place search (pipeline/FORMAT.md "Places"): normalisation, shard key choice and
// ranking. Pure functions, unit-tested; data.ts does the fetching.

/** [name, lat, lon, cellId, stateIdx, districtIdx, population, kind, alts?] */
export type PlaceEntry = [string, number, number, number, number, number, number, 0 | 1 | 2, string[]?];
export const KIND_LABEL = ['Town', 'Village', 'Locality'] as const;

/** norm(s) = NFKD, drop accents, lowercase, keep only [a-z0-9]. */
export function norm(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Words of a name, each normalised (for word-prefix matching: "Navi Mumbai" matches "mum"). */
export const normWords = (s: string) => s.normalize('NFKD').toLowerCase().split(/[^a-z0-9̀-ͯ]+/).map(norm).filter(Boolean);

/**
 * Which p/{key}.json shard answers a query: the key k with norm(query).startsWith(k).
 * Keys are prefix-free (3 chars, some split to 4). Returns:
 * - { key } when found,
 * - { needMore: true } when the query is shorter than the key it needs (keep typing),
 * - null when no shard can match.
 */
export function pickKey(query: string, keys: string[] | Set<string>): { key: string } | { needMore: true } | null {
  const q = norm(query);
  if (q.length < 3) return { needMore: true };
  const set = keys instanceof Set ? keys : new Set(keys);
  for (let len = 3; len <= Math.min(q.length, 8); len++) if (set.has(q.slice(0, len))) return { key: q.slice(0, len) };
  // Is there a longer key that this query is a prefix of? Then we need more characters.
  for (const k of set) if (k.length > q.length && k.startsWith(q)) return { needMore: true };
  return null;
}

/** Precomputed search keys for one entry. */
export interface Indexed {
  e: PlaceEntry;
  n: string; // norm(name)
  w: string[]; // normalised words
  a: string[]; // normalised alts
}
export const indexEntry = (e: PlaceEntry): Indexed => ({ e, n: norm(e[0]), w: normWords(e[0]), a: (e[8] ?? []).map(norm) });

/**
 * Match score (lower is better), or -1 for no match:
 * 0 exact name, 1 exact alternate ("Poona" -> Pune), 2 name prefix, 3 word prefix, 4 alt prefix.
 */
export function matchScore(x: Indexed, q: string): number {
  if (!q) return -1;
  if (x.n === q) return 0;
  if (x.a.includes(q)) return 1;
  if (x.n.startsWith(q)) return 2;
  if (x.w.some((w) => w.startsWith(q))) return 3;
  if (x.a.some((a) => a.startsWith(q))) return 4;
  return -1;
}

/** Best matches from an (already population-sorted) list; ties keep input order. */
export function rankMatches(list: Indexed[], query: string, limit: number): { x: Indexed; score: number }[] {
  const q = norm(query);
  const hits: { x: Indexed; score: number; i: number }[] = [];
  for (let i = 0; i < list.length; i++) {
    const s = matchScore(list[i], q);
    if (s >= 0) hits.push({ x: list[i], score: s, i });
  }
  hits.sort((a, b) => a.score - b.score || a.i - b.i);
  return hits.slice(0, limit);
}

/** Region names: same scale as matchScore (0 exact, 2 prefix, 3 word prefix). */
export function matchName(name: string, query: string): number {
  const q = norm(query);
  if (!q) return -1;
  const n = norm(name);
  if (n === q) return 0;
  if (n.startsWith(q)) return 2;
  return normWords(name).some((w) => w.startsWith(q)) ? 3 : -1;
}

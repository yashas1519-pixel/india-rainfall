import { describe, expect, it } from 'vitest';
import { buildGrid, cellKey, cellAt, haversineKm, locate, parseLatLon, type GridSpec } from './grid';

// A small synthetic grid: 10 x 10, step 0.25 from (10N, 70E). Land = a diagonal blob.
const spec: GridSpec = { lat0: 10, lon0: 70, step: 0.25, nlat: 10, nlon: 10 };
const index = new Int16Array(100).fill(-1);
const land: [number, number][] = [[2, 2], [2, 3], [5, 5], [5, 6], [9, 9]];
land.sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach(([r, c], id) => (index[r * 10 + c] = id));
const g = buildGrid(spec, index);

describe('grid', () => {
  it('indexes cells row-major', () => {
    expect(g.nCells).toBe(5);
    expect([g.rowOf[2], g.colOf[2]]).toEqual([5, 5]);
    expect(cellKey(g, 0)).toBe('10.50_70.50');
    expect(cellKey(g, 3)).toBe('11.25_71.50');
  });
  it('returns the cell under the point when it is land', () => {
    expect(locate(g, 10.5, 70.5)).toBe(0);
    expect(locate(g, 10.6, 70.62)).toBe(0); // rounds to (2,2)
    expect(locate(g, 10.4, 70.8)).toBe(1); // rounds to (2,3)
  });
  it('snaps a sea point to the nearest land cell within 3 cells', () => {
    // (4,5) is sea; (5,5) is one row up
    expect(locate(g, 11.0, 71.25)).toBe(2);
    // (5,8): nearest land is (5,6), two cells away
    expect(locate(g, 11.25, 72.0)).toBe(3);
  });
  it('uses great-circle distance to break ties sensibly', () => {
    // halfway between (2,3) and (5,5)? point at row 3.6 col 4.4 -> rounds to (4,4) sea.
    const id = locate(g, 10 + 3.6 * 0.25, 70 + 4.4 * 0.25);
    expect([1, 2]).toContain(id);
    const dTo1 = haversineKm(10.9, 71.1, 10.5, 70.75);
    const dTo2 = haversineKm(10.9, 71.1, 11.25, 71.25);
    expect(id).toBe(dTo1 < dTo2 ? 1 : 2);
  });
  it('gives up beyond 3 cells or outside the grid', () => {
    expect(locate(g, 10 + 0 * 0.25, 70 + 9 * 0.25)).toBeNull(); // (0,9): nearest land far away
    expect(locate(g, 0, 0)).toBeNull();
  });
  it('finds land just outside the grid edge', () => {
    // row 10 is outside; (9,9) is within 1 cell
    expect(locate(g, 10 + 10 * 0.25, 70 + 9 * 0.25)).toBe(4);
  });
  it('cellAt does not snap', () => {
    expect(cellAt(g, 11.0, 71.25)).toBeNull();
    expect(cellAt(g, 11.25, 71.25)).toBe(2);
  });
  it('haversine is sane', () => {
    expect(haversineKm(0, 0, 0, 1)).toBeCloseTo(111.19, 1);
  });
});

describe('parseLatLon', () => {
  it.each([
    ['18.52, 73.86', 18.52, 73.86],
    ['18.52 73.86', 18.52, 73.86],
    ['18.52N, 73.86E', 18.52, 73.86],
    ['18.52° N 73.86° E', 18.52, 73.86],
    ['19,72', 19, 72],
  ])('%s', (q, lat, lon) => expect(parseLatLon(q)).toEqual({ lat, lon }));
  it('rejects names', () => {
    expect(parseLatLon('Pune')).toBeNull();
    expect(parseLatLon('18.5')).toBeNull();
  });
});

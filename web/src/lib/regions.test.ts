import { describe, expect, it } from 'vitest';
import { dayIndex, MISSING, normalsFromSeries } from './domain';
import { findRegion, formatRegionParam, parseRegionParam, regionCells, regionSubtitle, regionTitle, type RegionIndex } from './regions';

describe('region URL param', () => {
  it('parses districts and states', () => {
    expect(parseRegionParam('district:MH-pune')).toEqual({ kind: 'district', code: 'MH-pune' });
    expect(parseRegionParam('state:MH')).toEqual({ kind: 'state', code: 'MH' });
    expect(parseRegionParam(' state:AN ')).toEqual({ kind: 'state', code: 'AN' });
  });
  it('round-trips', () => {
    for (const s of ['district:KA-bengaluru-urban', 'state:DL']) expect(formatRegionParam(parseRegionParam(s)!)).toBe(s);
  });
  it('rejects malformed or unsafe values', () => {
    for (const s of [null, '', 'MH', 'city:MH', 'district:', 'district:../x', 'state:MH/../../x', 'district:-x', 'state:a b'])
      expect(parseRegionParam(s)).toBeNull();
  });
});

describe('region index helpers', () => {
  const index: RegionIndex = {
    states: [
      { code: 'AN', name: 'Andaman and Nicobar', center: [92.7, 11.6], bbox: [92, 6, 94, 14], cells: 0 },
      { code: 'MH', name: 'Maharashtra', center: [75.7, 19.4], bbox: [72.6, 15.6, 80.9, 22], cells: 512 },
    ],
    districts: [
      { code: 'AN-nicobar', name: 'Nicobar', state: 0, center: [93.5, 8], bbox: [92, 6, 94, 9], cells: 0 },
      { code: 'MH-pune', name: 'Pune', state: 1, center: [74, 18.5], bbox: [73, 17.9, 75.2, 19.4], cells: 28 },
    ],
  };
  it('resolves codes to index positions', () => {
    const d = findRegion(index, { kind: 'district', code: 'MH-pune' })!;
    expect(d.idx).toBe(1);
    expect(d.state?.code).toBe('MH');
    expect(regionTitle(d)).toBe('Pune district');
    expect(regionSubtitle(d)).toBe('Maharashtra');
    const s = findRegion(index, { kind: 'state', code: 'MH' })!;
    expect(regionTitle(s)).toBe('Maharashtra');
    expect(regionSubtitle(s)).toBe('State average');
    expect(findRegion(index, { kind: 'district', code: 'MH' })).toBeNull();
    expect(findRegion(index, { kind: 'district', code: 'AN-nicobar' })!.ref.cells).toBe(0);
  });
  it('lists a region’s cells from cell_region.bin', () => {
    // 4 cells: (state, district)
    const cr = new Int16Array([1, 1, 1, 1, -1, -1, 1, -1]);
    expect(regionCells(cr, 'district', 1)).toEqual([0, 1]);
    expect(regionCells(cr, 'state', 1)).toEqual([0, 1, 3]);
    expect(regionCells(cr, 'district', 0)).toEqual([]);
  });
});

describe('region normals (from the region series’ own complete 1971–2020 months)', () => {
  // A series covering 1969..1972: 1969-1970 outside the period, 1971 complete, 1972 with a missing July day.
  const n = dayIndex(1973, 1, 1);
  const s = new Uint16Array(n).fill(MISSING);
  const fill = (y: number, tenths: number) => {
    for (let d = dayIndex(y, 1, 1); d < dayIndex(y + 1, 1, 1); d++) s[d] = tenths;
  };
  fill(1969, 1000); // 100 mm/day: must be ignored
  fill(1970, 1000);
  fill(1971, 10); // 1 mm/day
  fill(1972, 30); // 3 mm/day
  s[dayIndex(1972, 7, 4)] = MISSING;

  it('uses only years inside the period and only complete months', () => {
    const nm = normalsFromSeries(s, 1971, 2020);
    expect(nm[0]).toBeCloseTo((31 * 1 + 31 * 3) / 2); // Jan: both years
    expect(nm[1]).toBeCloseTo((28 * 1 + 29 * 3) / 2); // Feb: 1972 is a leap year
    expect(nm[6]).toBeCloseTo(31 * 1); // Jul: 1972 incomplete -> 1971 only
  });
  it('is null for months with no complete year', () => {
    const empty = new Uint16Array(n).fill(MISSING);
    expect(normalsFromSeries(empty, 1971, 2020).every((v) => v === null)).toBe(true);
  });
});

describe('placeholder district and names', () => {
  it('detects the placeholder and hides it from lookups', async () => {
    const { isPlaceholder, cleanIndex, findRegion } = await import('./regions');
    expect(isPlaceholder({ code: 'LA-data-not-available', name: 'DATA NOT AVAILABLE' })).toBe(true);
    expect(isPlaceholder({ code: 'MH-pune', name: 'Pune' })).toBe(false);
    const idx = cleanIndex({
      states: [{ code: 'LA', name: 'Ladakh', center: [77, 34], bbox: [75, 32, 80, 36], cells: 300 }],
      districts: [
        { code: 'LA-data-not-available', name: 'DATA NOT AVAILABLE', state: 0, center: [76, 35], bbox: [74, 34, 79, 36], cells: 181 },
        { code: 'AN-north-middle-andaman', name: 'North  & Middle Andaman', state: 0, center: [92.9, 12.6], bbox: [92, 12, 93, 13], cells: 0 },
      ],
    });
    expect(findRegion(idx, { kind: 'district', code: 'LA-data-not-available' })).toBeNull();
    expect(idx.districts[1].name).toBe('North & Middle Andaman');
  });
});

import { describe, expect, it } from 'vitest';
import { dayIndex, MISSING } from './domain';
import { hundredYearMean, meanOfYearsBefore, periodValue, rainyValue, toCsv } from './stateTable';

const N_DAYS = dayIndex(2025, 12, 31) + 1;
/** 1901–2025 series of a constant tenths-of-mm value, with optional overrides. */
function series(tenths: number, edit?: (s: Uint16Array) => void): Uint16Array {
  const s = new Uint16Array(N_DAYS).fill(tenths);
  edit?.(s);
  return s;
}
const NORMAL: [number, number] = [1971, 2020];

describe('state averages table', () => {
  it('gives the day value in mm', () => {
    const s = series(25);
    expect(periodValue(s, { kind: 'day', day: dayIndex(2005, 7, 26) }, NORMAL, 2025)).toEqual({ value: 2.5, ref: null, pct: null });
  });

  it('compares a month with its 1971–2020 normal', () => {
    const s = series(10, (a) => {
      for (let d = 1; d <= 31; d++) a[dayIndex(2025, 7, d)] = 5; // July 2025 at half the usual rain
    });
    const r = periodValue(s, { kind: 'month', y: 2025, m: 7 }, NORMAL, 2025);
    expect(r.value).toBeCloseTo(15.5);
    expect(r.ref).toBeCloseTo(31);
    expect(r.pct).toBe(-50);
  });

  it('compares a year with the mean of the 100 years before it', () => {
    const s = series(10, (a) => {
      for (let i = dayIndex(2025, 1, 1); i <= dayIndex(2025, 12, 31); i++) a[i] = 13; // 2025 30% wetter
    });
    const r = periodValue(s, { kind: 'year', y: 2025 }, NORMAL, 2025);
    expect(r.value).toBeCloseTo(474.5);
    expect(r.ref).toBeCloseTo((75 * 365 + 25 * 366) / 100, 5); // 1925–2024 has 25 leap years (2000 is one)
    expect(r.pct).toBe(30);
  });

  it('has no 100-year comparison before 2001, and none when too few years are complete', () => {
    const s = series(10);
    expect(hundredYearMean(s, 2000, 2025)).toBeNull();
    expect(hundredYearMean(s, 2001, 2025)).not.toBeNull();
    const gappy = series(10, (a) => {
      for (let y = 1930; y < 1936; y++) a[dayIndex(y, 6, 1)] = MISSING; // 6 incomplete years in 1925–2024
    });
    expect(hundredYearMean(gappy, 2025, 2025)).toBeNull();
  });

  it('leaves an incomplete month without a total or departure', () => {
    const s = series(10, (a) => (a[dayIndex(2025, 2, 10)] = MISSING));
    expect(periodValue(s, { kind: 'month', y: 2025, m: 2 }, NORMAL, 2025)).toMatchObject({ value: null, pct: null });
  });

  it('writes CSV with quoting', () => {
    expect(toCsv(['State', 'mm'], [['Jammu & Kashmir', 1.5], ['Dadra, Daman "DD"', null]])).toBe(
      'State,mm\r\nJammu & Kashmir,1.5\r\n"Dadra, Daman ""DD""",\r\n',
    );
  });

  it('gives rainy days with the 100-year mean before the year and the difference in days', () => {
    const per = Array.from({ length: 125 }, (_, k) => 60 + (k % 2)); // 1901: 60, 1902: 61, …
    per[2025 - 1901] = 70.4;
    const r = rainyValue(per, 2025); // 1925–2024: 50 x 60 and 50 x 61
    expect(r.value).toBe(70.4);
    expect(r.ref).toBeCloseTo(60.5);
    expect(r.pct).toBe(9.9);
    expect(rainyValue(per, 2000)).toEqual({ value: 61, ref: null, pct: null }); // no 100 earlier years
  });

  it('needs 95 of the 100 years for the rainy-day mean', () => {
    const per: (number | null)[] = Array(125).fill(50);
    for (let y = 1930; y < 1935; y++) per[y - 1901] = null; // 5 missing: still 95
    expect(meanOfYearsBefore(per, 2025)).toBe(50);
    per[1935 - 1901] = null; // 6 missing
    expect(meanOfYearsBefore(per, 2025)).toBeNull();
    per[2025 - 1901] = null;
    expect(rainyValue(per, 2025)).toEqual({ value: null, ref: null, pct: null });
  });
});

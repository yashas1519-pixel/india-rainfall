// State averages table: one row per series (state or all-India) for a day, a month or a year. Pure, unit-tested.

import { annualTotals, departurePct, monthStats, normalsFromSeries, START_YEAR, valueAt, yearStats, type Series } from './domain';

export type TablePeriod = { kind: 'day'; day: number } | { kind: 'month'; y: number; m: number } | { kind: 'year'; y: number };

export interface PeriodValue {
  value: number | null; // mm (day: that day; month/year: total)
  ref: number | null; // month: 1971–2020 normal; year: mean of the 100 years before; day: none
  pct: number | null; // % departure of value from ref (rainy days: the difference in days)
}

const YEARS_BEFORE = 100;
const MIN_YEARS = 95; // of the 100, as on the map

// Per-series caches: annual totals and monthly normals don't change, so compute them once per series.
const annualCache = new WeakMap<Series, (number | null)[]>();
const normalsCache = new WeakMap<Series, (number | null)[]>();

/** Mean annual total over the 100 years before `y` (null before START_YEAR + 100 or with < 95 complete years). */
export function hundredYearMean(s: Series, y: number, lastYear: number): number | null {
  let totals = annualCache.get(s);
  if (!totals) annualCache.set(s, (totals = annualTotals(s, lastYear)));
  return meanOfYearsBefore(totals, y);
}

/** Mean of `perYear` (index 0 = START_YEAR) over the 100 years before `y`; null before START_YEAR + 100 or with < 95 values. */
export function meanOfYearsBefore(perYear: (number | null)[], y: number): number | null {
  const y0 = y - YEARS_BEFORE;
  if (y0 < START_YEAR) return null;
  let sum = 0, n = 0;
  for (let k = y0; k < y; k++) {
    const t = perYear[k - START_YEAR];
    if (t != null) { sum += t; n++; }
  }
  return n >= MIN_YEARS ? sum / n : null;
}

/** Rainy days in `y` for one region (average days per year, index 0 = START_YEAR), its 100-year mean and the difference in days. */
export function rainyValue(perYear: (number | null)[], y: number): PeriodValue {
  const value = perYear[y - START_YEAR] ?? null;
  const ref = meanOfYearsBefore(perYear, y);
  return { value, ref, pct: value == null || ref == null ? null : Math.round((value - ref) * 10) / 10 };
}

export function periodValue(s: Series, p: TablePeriod, normalPeriod: [number, number], lastYear: number): PeriodValue {
  if (p.kind === 'day') return { value: valueAt(s, p.day), ref: null, pct: null };
  if (p.kind === 'month') {
    const value = monthStats(s, p.y, p.m).total;
    let normals = normalsCache.get(s);
    if (!normals) normalsCache.set(s, (normals = normalsFromSeries(s, normalPeriod[0], normalPeriod[1])));
    const ref = normals[p.m - 1];
    return { value, ref, pct: value == null ? null : departurePct(value, ref) };
  }
  const value = yearStats(s, p.y).total;
  const ref = hundredYearMean(s, p.y, lastYear);
  return { value, ref, pct: value == null ? null : departurePct(value, ref) };
}

/** CSV text (RFC 4180 quoting) for a header row and data rows. */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

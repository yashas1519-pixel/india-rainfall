// Pure domain maths: dates <-> day index, IMD categories, stats over a daily series.
// No DOM, no fetch: everything here is unit-tested with small synthetic arrays.

export const START_YEAR = 1901;
export const MISSING = 65535;
export const RAINY_TENTHS = 25; // >= 2.5 mm
export const HEAVY_TENTHS = 645; // >= 64.5 mm
const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(START_YEAR, 0, 1);

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface YMD {
  y: number;
  m: number; // 1-12
  d: number; // 1-31
}

export const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysInMonth = (y: number, m: number) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
export const daysInYear = (y: number) => (isLeap(y) ? 366 : 365);

/** Days since 1901-01-01 (0 = 1 Jan 1901). */
export function dayIndex(y: number, m: number, d: number): number {
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / DAY_MS);
}

export function dateFromIndex(i: number): YMD {
  const t = new Date(EPOCH + i * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export const weekday = (i: number) => new Date(EPOCH + i * DAY_MS).getUTCDay();

/** "2005-07-15" -> day index, or null if malformed / not a real date. */
export function parseISODate(s: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return dayIndex(y, mo, d);
}

const pad = (n: number) => String(n).padStart(2, '0');
export function toISODate(i: number): string {
  const { y, m, d } = dateFromIndex(i);
  return `${y}-${pad(m)}-${pad(d)}`;
}
export function formatDate(i: number, style: 'short' | 'long' = 'short'): string {
  const { y, m, d } = dateFromIndex(i);
  return `${d} ${style === 'long' ? MONTHS[m - 1] : MONTHS_SHORT[m - 1]} ${y}`;
}

// ---------------------------------------------------------------- intensity

export type Intensity = 'none' | 'very_light' | 'light' | 'moderate' | 'heavy' | 'very_heavy' | 'extreme';
export const INTENSITIES: Intensity[] = ['none', 'very_light', 'light', 'moderate', 'heavy', 'very_heavy', 'extreme'];

/** Upper bounds in tenths of mm, inclusive (IMD daily categories). */
const INTENSITY_MAX_TENTHS = [0, 24, 155, 644, 1155, 2044, Infinity];

export const toTenths = (mm: number) => Math.round(mm * 10);

export function intensityOf(mm: number): Intensity {
  const t = toTenths(mm);
  for (let k = 0; k < INTENSITY_MAX_TENTHS.length; k++) if (t <= INTENSITY_MAX_TENTHS[k]) return INTENSITIES[k];
  return 'extreme';
}

export const INTENSITY_LABEL: Record<Intensity, string> = {
  none: 'No rain',
  very_light: 'Very light rain',
  light: 'Light rain',
  moderate: 'Moderate rain',
  heavy: 'Heavy rain',
  very_heavy: 'Very heavy rain',
  extreme: 'Extremely heavy rain',
};

/** Two-line headline in the style of the reference ("Storm / with Heavy Rain"). */
export const INTENSITY_HEADLINE: Record<Intensity, [string, string]> = {
  none: ['Sunny', 'No rain'],
  very_light: ['Partly cloudy', 'Very light rain'],
  light: ['Overcast', 'with Light rain'],
  moderate: ['Rainy', 'with Moderate rain'],
  heavy: ['Thunderstorm', 'with Heavy rain'],
  very_heavy: ['Thunderstorm', 'Very heavy rain'],
  extreme: ['Severe storm', 'Extremely heavy rain'],
};

export type Scene = 'sunny' | 'partly' | 'light' | 'rain' | 'storm';

/** Background scene from a day's mm (PLAN.md thresholds). null (no data) -> partly cloudy. */
export function sceneOf(mm: number | null): Scene {
  if (mm == null) return 'partly';
  const t = toTenths(mm);
  if (t <= 0) return 'sunny';
  if (t < 25) return 'partly';
  if (t < 156) return 'light';
  if (t < 645) return 'rain';
  return 'storm';
}

// ---------------------------------------------------------------- departure

export type Departure = 'large_excess' | 'excess' | 'normal' | 'deficient' | 'large_deficient' | 'no_rain';

export const DEPARTURE_LABEL: Record<Departure, string> = {
  large_excess: 'Large excess',
  excess: 'Excess',
  normal: 'Normal',
  deficient: 'Deficient',
  large_deficient: 'Large deficient',
  no_rain: 'No rain',
};

/** % departure from normal, rounded to a whole percent. null when the normal is unknown or zero. */
export function departurePct(actual: number, normal: number | null): number | null {
  if (normal == null || !(normal > 0) || !Number.isFinite(actual)) return null;
  const p = Math.round(((actual - normal) / normal) * 100);
  return actual > 0 && p <= -100 ? -99 : p; // any rain at all is not "no rain"
}

export function departureCategory(pct: number): Departure {
  if (pct <= -100) return 'no_rain';
  if (pct <= -60) return 'large_deficient';
  if (pct <= -20) return 'deficient';
  if (pct < 20) return 'normal';
  if (pct < 60) return 'excess';
  return 'large_excess';
}

/** Cells whose long-term mean annual total is below this (mm) are IMD border cells with near-empty data, not real
 *  deserts (the driest real cells, in Ladakh and west Rajasthan, average well over 100 mm). No departure is shown for them. */
export const MIN_ANNUAL_MEAN = 100;

/**
 * Per-cell mean of annual totals (whole mm) over rows k0..k1 of a [years × n] array.
 * Missing years are skipped; a cell with fewer than `minPresent` of the years (default 95%) gets NaN.
 * (e.g. 1925–2024: every cell has all 100 years except 79 Saurashtra-coast cells, which lack one.)
 */
export function cellMeans(annual: Uint16Array, n: number, k0: number, k1: number, minPresent = Math.ceil((k1 - k0 + 1) * 0.95)): Float32Array {
  const sum = new Float64Array(n), cnt = new Uint16Array(n);
  for (let k = Math.max(0, k0); k <= k1 && (k + 1) * n <= annual.length; k++) {
    const row = k * n;
    for (let i = 0; i < n; i++) {
      const v = annual[row + i];
      if (v !== MISSING) { sum[i] += v; cnt[i]++; }
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = cnt[i] >= minPresent && cnt[i] > 0 ? sum[i] / cnt[i] : NaN;
  return out;
}

/** Years in the comparison window: a year is compared with the 100 years just before it. */
export const MEAN_YEARS = 100;

/** The MEAN_YEARS years before `y`, or null when the record doesn't reach back that far. */
export function meanWindow(y: number, firstYear: number): [number, number] | null {
  const y0 = y - MEAN_YEARS;
  return y0 >= firstYear ? [y0, y - 1] : null;
}

/** % departure of an annual total from a cell's long-term mean; null when either is missing or the mean is unreliable. */
export function annualDeparture(total: number, mean: number): number | null {
  if (total === MISSING || !(mean >= MIN_ANNUAL_MEAN)) return null;
  return departurePct(total, mean);
}

// ---------------------------------------------------------------- series stats

export type Series = Uint16Array;

/** Value in mm at day i, or null if missing / out of range. Series are in 0.1 mm units. */
export function valueAt(s: Series, i: number): number | null {
  if (i < 0 || i >= s.length) return null;
  const v = s[i];
  return v === MISSING ? null : v / 10;
}

export interface PeriodStats {
  total: number | null; // mm; null if any day missing
  present: number; // days with data
  days: number;
  rainyDays: number;
  heavyDays: number;
  maxMm: number | null;
  maxDay: number | null; // day index of heaviest day
}

/** Stats over [from, to) day indices. Total is null unless every day has data. */
export function periodStats(s: Series, from: number, to: number): PeriodStats {
  let sum = 0, present = 0, rainy = 0, heavy = 0, max = -1, maxDay = -1;
  const a = Math.max(0, from), b = Math.min(s.length, to);
  for (let i = a; i < b; i++) {
    const v = s[i];
    if (v === MISSING) continue;
    present++;
    sum += v;
    if (v >= RAINY_TENTHS) rainy++;
    if (v >= HEAVY_TENTHS) heavy++;
    if (v > max) { max = v; maxDay = i; }
  }
  const days = to - from;
  return {
    total: present === days && days > 0 ? sum / 10 : null,
    present,
    days,
    rainyDays: rainy,
    heavyDays: heavy,
    maxMm: present ? max / 10 : null,
    maxDay: present ? maxDay : null,
  };
}

export const monthRange = (y: number, m: number): [number, number] => {
  const a = dayIndex(y, m, 1);
  return [a, a + daysInMonth(y, m)];
};
export const yearRange = (y: number): [number, number] => {
  const a = dayIndex(y, 1, 1);
  return [a, a + daysInYear(y)];
};

export const monthStats = (s: Series, y: number, m: number) => periodStats(s, ...monthRange(y, m));
export const yearStats = (s: Series, y: number) => periodStats(s, ...yearRange(y));

/** Monthly totals (mm, null if incomplete) for one year. */
export function monthlyTotals(s: Series, y: number): (number | null)[] {
  return Array.from({ length: 12 }, (_, k) => monthStats(s, y, k + 1).total);
}

/** Annual totals for every year from START_YEAR covered by the series. */
export function annualTotals(s: Series, lastYear: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let y = START_YEAR; y <= lastYear; y++) out.push(yearStats(s, y).total);
  return out;
}

/** Mean monthly totals over complete months in [y0, y1]; null for a month with no complete year. */
export function normalsFromSeries(s: Series, y0: number, y1: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let m = 1; m <= 12; m++) {
    let sum = 0, n = 0;
    for (let y = y0; y <= y1; y++) {
      const t = monthStats(s, y, m).total;
      if (t != null) { sum += t; n++; }
    }
    out.push(n ? sum / n : null);
  }
  return out;
}

/** Trailing moving average; null until `minPresent` of the last `win` values exist. */
export function movingAverage(v: (number | null)[], win = 10, minPresent = 5): (number | null)[] {
  return v.map((_, i) => {
    let sum = 0, n = 0;
    for (let k = Math.max(0, i - win + 1); k <= i; k++) if (v[k] != null) { sum += v[k]!; n++; }
    return n >= minPresent && v[i] != null ? sum / n : null;
  });
}

// ---------------------------------------------------------------- formatting

export function fmtMm(mm: number | null, digits?: number): string {
  if (mm == null) return '—';
  const d = digits ?? (mm >= 100 ? 0 : 1);
  return mm.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
}

/** At ≥ +200% (3× normal) a percentage stops being readable ("+2741%"), so say "28×" instead. */
export function timesNormal(p: number | null): number | null {
  if (p == null || p < 200) return null;
  const x = (p + 100) / 100;
  return x < 10 ? Math.round(x * 10) / 10 : Math.round(x);
}

export function fmtPct(p: number | null): string {
  if (p == null) return '—';
  const x = timesNormal(p);
  if (x != null) return `${x}×`;
  return `${p > 0 ? '+' : p < 0 ? '−' : '±'}${Math.abs(p)}%`;
}

export function fmtLatLon(lat: number, lon: number): string {
  return `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E`;
}

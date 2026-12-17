// Shared colour ramps for maps, heat-maps and the date picker.
// Sequential: one hue (blue), light -> dark. Zero rain is a faint neutral so "dry" differs from "no cell".

import { INTENSITIES, INTENSITY_LABEL, type Departure, type Intensity } from './domain';

export const DRY = 'rgba(255, 255, 255, 0.14)';
export const MISSING_FILL = 'rgba(255, 255, 255, 0.05)';

/** 7-step blue ramp (light -> dark). */
export const RAMP = ['#e3effd', '#cce3fd', '#84b9f3', '#519ced', '#2370cd', '#1757ac', '#0e3d7e'];

/** One colour per IMD intensity category: none, very light ... extreme. */
export const INTENSITY_COLORS: Record<Intensity, string> = {
  none: DRY,
  very_light: '#cce3fd',
  light: '#84b9f3',
  moderate: '#519ced',
  heavy: '#2370cd',
  very_heavy: '#1757ac',
  extreme: '#0e3d7e',
};

/** Upper bounds (tenths of mm, inclusive) matching domain.intensityOf. */
const BOUNDS = [0, 24, 155, 644, 1155, 2044];

export function intensityIndex(tenths: number): number {
  for (let k = 0; k < BOUNDS.length; k++) if (tenths <= BOUNDS[k]) return k;
  return 6;
}

/** Colour for a daily value in tenths of mm; 65535 (missing) -> null. */
export function intensityColor(tenths: number): string | null {
  if (tenths === 65535) return null;
  return INTENSITY_COLORS[INTENSITIES[intensityIndex(tenths)]];
}

export const INTENSITY_LEGEND = INTENSITIES.map((k) => ({ key: k, label: INTENSITY_LABEL[k], color: INTENSITY_COLORS[k] }));

/** mm thresholds for monthly and annual totals (lower bounds of steps 1..n). */
export const MONTH_STEPS = [1, 50, 100, 200, 400, 800];
export const YEAR_STEPS = [1, 500, 1000, 1500, 2500, 4000];
/** Rainy days in a year (lower bounds): 0, 1–19, 20–39, 40–59, 60–89, 90–129, ≥ 130. Across India the middle half of
 *  cells usually has ~35–90, Rajasthan's desert under 20, the west coast and the north-east 130 or more. */
export const RAINY_STEPS = [1, 20, 40, 60, 90, 130];
export const RAINY_LEGEND = [{ label: '0', color: DRY }, ...stepLegend(RAINY_STEPS).slice(1)];

/**
 * Colour for a total in mm against ascending thresholds (lower bounds):
 * below thresholds[0] -> DRY, then ramp steps.
 */
export function mmStepColor(mm: number, thresholds: number[]): string {
  if (mm < thresholds[0]) return DRY;
  let k = 0;
  while (k + 1 < thresholds.length && mm >= thresholds[k + 1]) k++;
  return RAMP[Math.min(RAMP.length - 1, 1 + k)]; // up to 6 thresholds -> ramp steps 1..6
}

export function stepLegend(thresholds: number[]): { label: string; color: string }[] {
  const out = [{ label: `< ${thresholds[0]}`, color: DRY }];
  thresholds.forEach((t, k) => {
    const next = thresholds[k + 1];
    out.push({ label: next ? `${t.toLocaleString('en-IN')}–${(next - 1).toLocaleString('en-IN')}` : `≥ ${t.toLocaleString('en-IN')}`, color: mmStepColor(t, thresholds) });
  });
  return out;
}

/** Departure from the long-term mean: warm for deficit, neutral for normal, the rain blues for excess. */
export const DEPARTURE_COLORS: Record<Departure, string> = {
  no_rain: '#b3261e', // same as large deficient: a whole dry year is only possible on cells already excluded
  large_deficient: '#b3261e',
  deficient: '#f08a3c',
  normal: '#c6cbc3', // solid, so "normal" looks the same everywhere on the map whatever the background scene
  excess: '#84b9f3',
  large_excess: '#1757ac',
};

/** Legend rows, driest first: the IMD category and its % range (shown on a second line). */
export const DEPARTURE_LEGEND: { key: Departure; label: string; range: string; color: string }[] = (
  [
    ['large_deficient', 'Large deficient', '≤\u00a0−60%'],
    ['deficient', 'Deficient', '−59% to −20%'],
    ['normal', 'Normal', '−19% to +19%'],
    ['excess', 'Excess', '+20% to +59%'],
    ['large_excess', 'Large excess', '≥\u00a0+60%'],
  ] as const
).map(([key, label, range]) => ({ key, label, range, color: DEPARTURE_COLORS[key] }));

/** Readable ink on top of a ramp colour (for labels drawn on cells). */
export const inkOn = (color: string) => (['#e3effd', '#cce3fd', '#84b9f3'].includes(color) ? '#0e2a40' : '#fff');

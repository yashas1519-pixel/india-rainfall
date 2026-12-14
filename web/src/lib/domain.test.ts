import { describe, expect, it } from 'vitest';
import {
  annualDeparture, annualTotals, cellMeans, dateFromIndex, meanWindow, dayIndex, departureCategory, departurePct, fmtPct, intensityOf, isLeap,
  monthStats, movingAverage, normalsFromSeries, parseISODate, periodStats, sceneOf, toISODate, valueAt,
  weekday, MISSING,
} from './domain';

describe('day index <-> date', () => {
  it('anchors at 1 Jan 1901', () => {
    expect(dayIndex(1901, 1, 1)).toBe(0);
    expect(dateFromIndex(0)).toEqual({ y: 1901, m: 1, d: 1 });
  });
  it('ends at 31 Dec 2025 = N_DAYS - 1', () => {
    expect(dayIndex(2025, 12, 31)).toBe(45655);
    expect(dateFromIndex(45655)).toEqual({ y: 2025, m: 12, d: 31 });
  });
  it('handles leap years, including century rules', () => {
    expect(isLeap(1904)).toBe(true);
    expect(isLeap(1900)).toBe(false);
    expect(isLeap(2000)).toBe(true);
    expect(isLeap(2023)).toBe(false);
    expect(dayIndex(1904, 3, 1) - dayIndex(1904, 2, 28)).toBe(2); // 29 Feb exists
    expect(dayIndex(1903, 3, 1) - dayIndex(1903, 2, 28)).toBe(1);
    expect(dayIndex(2001, 1, 1) - dayIndex(2000, 1, 1)).toBe(366);
    expect(dateFromIndex(dayIndex(2000, 2, 29))).toEqual({ y: 2000, m: 2, d: 29 });
  });
  it('round-trips every day', () => {
    for (let i = 0; i < 45656; i += 7) expect(parseISODate(toISODate(i))).toBe(i);
  });
  it('rejects impossible dates', () => {
    expect(parseISODate('1903-02-29')).toBeNull();
    expect(parseISODate('2005-13-01')).toBeNull();
    expect(parseISODate('15/07/2005')).toBeNull();
    expect(parseISODate('2004-02-29')).toBe(dayIndex(2004, 2, 29));
  });
  it('knows weekdays', () => {
    expect(weekday(dayIndex(1901, 1, 1))).toBe(2); // Tuesday
    expect(weekday(dayIndex(2005, 7, 15))).toBe(5); // Friday
  });
});

describe('IMD daily intensity', () => {
  const cases: [number, string][] = [
    [0, 'none'], [0.1, 'very_light'], [2.4, 'very_light'], [2.5, 'light'], [15.5, 'light'],
    [15.6, 'moderate'], [64.4, 'moderate'], [64.5, 'heavy'], [115.5, 'heavy'], [115.6, 'very_heavy'],
    [204.4, 'very_heavy'], [204.5, 'extreme'], [944.2, 'extreme'],
  ];
  it.each(cases)('%s mm -> %s', (mm, cat) => expect(intensityOf(mm)).toBe(cat));
  it('is robust to float noise from tenths', () => {
    expect(intensityOf(25 / 10)).toBe('light');
    expect(intensityOf(0.1 + 0.2 + 2.2)).toBe('light'); // 2.5000000000000004
  });
  it('maps to scenes', () => {
    expect(sceneOf(0)).toBe('sunny');
    expect(sceneOf(2.4)).toBe('partly');
    expect(sceneOf(2.5)).toBe('light');
    expect(sceneOf(15.6)).toBe('rain');
    expect(sceneOf(64.5)).toBe('storm');
    expect(sceneOf(null)).toBe('partly');
  });
});

describe('percent formatting', () => {
  it('keeps normal-sized departures as percentages', () => {
    expect(fmtPct(32)).toBe('+32%');
    expect(fmtPct(-45)).toBe('−45%');
    expect(fmtPct(199)).toBe('+199%');
    expect(fmtPct(null)).toBe('—');
  });
  it('switches to "× normal" from 3× upwards', () => {
    expect(fmtPct(200)).toBe('3×');
    expect(fmtPct(450)).toBe('5.5×');
    expect(fmtPct(2741)).toBe('28×');
  });
});

describe('departure from normal', () => {
  it('computes rounded percentages', () => {
    expect(departurePct(132, 100)).toBe(32);
    expect(departurePct(80.4, 100)).toBe(-20);
    expect(departurePct(50, 0)).toBeNull();
    expect(departurePct(50, null)).toBeNull();
    expect(departurePct(0, 100)).toBe(-100);
    expect(departurePct(0.1, 1000)).toBe(-99); // some rain is never "no rain"
  });
  const cases: [number, string][] = [
    [200, 'large_excess'], [60, 'large_excess'], [59, 'excess'], [20, 'excess'], [19, 'normal'], [0, 'normal'],
    [-19, 'normal'], [-20, 'deficient'], [-59, 'deficient'], [-60, 'large_deficient'], [-99, 'large_deficient'],
    [-100, 'no_rain'],
  ];
  it.each(cases)('%s%% -> %s', (p, cat) => expect(departureCategory(p)).toBe(cat));
});

describe('series stats', () => {
  // 1901 (non-leap) + 1904 needed for leap tests: build a series covering 1901-1904.
  const n = dayIndex(1905, 1, 1);
  const s = new Uint16Array(n);
  // Jan 1901: 1.0 mm every day, a 70 mm day on the 10th, missing nothing.
  for (let d = 0; d < 31; d++) s[d] = 10;
  s[9] = 700;
  // Feb 1901: one missing day
  s[dayIndex(1901, 2, 5)] = MISSING;
  // 29 Feb 1904
  s[dayIndex(1904, 2, 29)] = 30;

  it('reads values', () => {
    expect(valueAt(s, 9)).toBe(70);
    expect(valueAt(s, dayIndex(1901, 2, 5))).toBeNull();
    expect(valueAt(s, -1)).toBeNull();
    expect(valueAt(s, n)).toBeNull();
  });
  it('month stats', () => {
    const jan = monthStats(s, 1901, 1);
    expect(jan.total).toBeCloseTo(30 + 70);
    expect(jan.rainyDays).toBe(1);
    expect(jan.heavyDays).toBe(1);
    expect(jan.maxMm).toBe(70);
    expect(jan.maxDay).toBe(9);
    const feb = monthStats(s, 1901, 2);
    expect(feb.total).toBeNull(); // incomplete month
    expect(feb.present).toBe(27);
    const feb04 = monthStats(s, 1904, 2);
    expect(feb04.days).toBe(29);
    expect(feb04.total).toBeCloseTo(3);
  });
  it('annual totals and normals', () => {
    const t = annualTotals(s, 1904);
    expect(t[0]).toBeNull(); // Feb 1901 incomplete
    expect(t[1]).toBe(0);
    expect(t[3]).toBeCloseTo(3);
    const nm = normalsFromSeries(s, 1901, 1904);
    expect(nm[0]).toBeCloseTo(100 / 4);
    expect(nm[1]).toBeCloseTo(3 / 3); // 1901 Feb excluded
  });
  it('periodStats with no data', () => {
    const empty = new Uint16Array(10).fill(MISSING);
    const p = periodStats(empty, 0, 10);
    expect(p.total).toBeNull();
    expect(p.maxDay).toBeNull();
  });
  it('moving average needs enough values', () => {
    const v = [1, 2, null, 4, 5, 6, 7];
    const ma = movingAverage(v, 10, 5);
    expect(ma.slice(0, 5)).toEqual([null, null, null, null, null]);
    expect(ma[5]).toBeCloseTo((1 + 2 + 4 + 5 + 6) / 5);
  });
});

describe('long-term mean map', () => {
  // 3 years x 3 cells, row-major [year][cell]
  const annual = new Uint16Array([
    1000, 200, 50,
    1200, MISSING, 70,
    800, 400, 60,
  ]);
  it('averages each cell over the chosen years, skipping missing ones', () => {
    const m = cellMeans(annual, 3, 0, 2, 2);
    expect(Array.from(m)).toEqual([1000, 300, 60]);
  });
  it('gives NaN when too few years are present', () => {
    expect(Number.isNaN(cellMeans(annual, 3, 0, 2, 3)[1])).toBe(true);
  });
  it('uses only the requested years and ignores rows past the end', () => {
    expect(Array.from(cellMeans(annual, 3, 1, 5, 1))).toEqual([1000, 400, 65]);
  });
  it('compares a year with the 100 years just before it', () => {
    expect(meanWindow(2025, 1901)).toEqual([1925, 2024]);
    expect(meanWindow(2001, 1901)).toEqual([1901, 2000]);
    expect(meanWindow(2000, 1901)).toBeNull(); // only 99 earlier years exist
  });
  it('computes the departure and drops unreliable cells', () => {
    expect(annualDeparture(750, 1000)).toBe(-25);
    expect(annualDeparture(1300, 1000)).toBe(30);
    expect(annualDeparture(0, 60)).toBeNull(); // border cell with a near-empty mean
    expect(annualDeparture(MISSING, 1000)).toBeNull();
    expect(annualDeparture(500, NaN)).toBeNull();
  });
});

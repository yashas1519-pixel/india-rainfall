// Generated description sentence for the Overview (PLAN.md: "Pune got 87.3 mm, heavy rain.
// July 2005 ended 32% above normal (Excess).")

import type { DayView } from './data';
import { DEPARTURE_LABEL, INTENSITY_LABEL, MONTHS, dateFromIndex, fmtMm, intensityOf, timesNormal } from './domain';

export function describeDay(place: string, day: number, v: DayView, area = false): string {
  const { y, m, d } = dateFromIndex(day);
  const when = `${d} ${MONTHS[m - 1]} ${y}`;
  const parts: string[] = [];

  if (v.mm == null) parts.push(`There is no reading for ${place} on ${when}.`);
  else if (v.mm === 0) parts.push(area ? `${place} stayed dry on ${when}.` : `No rain fell at ${place} on ${when}.`);
  else
    parts.push(
      `${place} ${area ? 'averaged' : 'got'} ${fmtMm(v.mm)} mm on ${when}: ${INTENSITY_LABEL[intensityOf(v.mm)].toLowerCase()}.`,
    );

  const mo = v.month;
  const month = `${MONTHS[m - 1]} ${y}`;
  if (mo.total === 0) parts.push(`${month} was completely dry.`);
  else if (mo.total != null) {
    if (mo.pct != null && mo.category) {
      const x = timesNormal(mo.pct);
      if (x != null) {
        parts.push(`${month} got about ${x} times its normal rain (${DEPARTURE_LABEL[mo.category]}), with ${fmtMm(mo.total, 0)} mm.`);
      } else {
        const rel = mo.pct === 0 ? 'exactly at' : `${Math.abs(mo.pct)}% ${mo.pct > 0 ? 'above' : 'below'}`;
        parts.push(`${month} ended ${rel} normal (${DEPARTURE_LABEL[mo.category]}), with ${fmtMm(mo.total, 0)} mm.`);
      }
    } else {
      const rd = mo.rainyDays ? `over ${mo.rainyDays} rainy day${mo.rainyDays === 1 ? '' : 's'}` : 'without a single rainy day';
      parts.push(`${month} totalled ${fmtMm(mo.total, mo.total < 10 ? 1 : 0)} mm ${rd}.`);
    }
  }

  if (mo.maxMm != null && mo.maxMm > 0 && mo.maxDay != null) {
    if (mo.maxDay === day) parts.push('It was the wettest day of the month.');
    else {
      const md = dateFromIndex(mo.maxDay).d;
      parts.push(
        `The month's heaviest day was the ${ordinal(md)}, with ${fmtMm(mo.maxMm)} mm` +
          (mo.heavyDays > 0 ? `, and it had ${mo.heavyDays} heavy-rain day${mo.heavyDays === 1 ? '' : 's'}.` : '.'),
      );
    }
  }

  return parts.join(' ');
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** "1901–1928, 2024" */
export function yearRanges(years: number[]): string {
  const out: string[] = [];
  let a = years[0], b = years[0];
  for (let i = 1; i <= years.length; i++) {
    const y = years[i];
    if (y === b + 1) b = y;
    else {
      out.push(a === b ? String(a) : `${a}–${b}`);
      a = b = y;
    }
  }
  return years.length ? out.join(', ') : 'none yet';
}

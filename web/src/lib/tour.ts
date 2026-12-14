// Guided tour: step list and card placement maths. Pure; loaded with the lazy Tour chunk.

export interface TourStep {
  /** value of a data-tour="…" attribute, or null for a centred card */
  target: string | null;
  title: string;
  text: string;
}

export const STEPS: TourStep[] = [
  {
    target: null,
    title: 'Welcome to India Rainfall',
    text: "Daily rainfall for every place in India, for every day from 1901 to 2025, from the India Meteorological Department's gridded data. This 1-minute tour shows you what is where.",
  },
  {
    target: 'search',
    title: 'Search any place',
    text: 'Type a city, town, village, district or state. Old names work too, like Bombay or Poona. Shortcut: press / or Ctrl K.',
  },
  { target: 'date', title: 'Pick a date', text: 'Jump to any day from 1 January 1901 to 31 December 2025.' },
  {
    target: 'day',
    title: 'The day at a glance',
    text: 'How much it rained, in IMD\'s own words, from "Sunny · No rain" to "Extremely heavy rain". The background changes with it: sun, clouds, rain or a thunderstorm.',
  },
  {
    target: 'week',
    title: 'Move through the week',
    text: 'Seven days around your date. Click a day, use the ← → keys, or swipe to step day by day.',
  },
  {
    target: 'place',
    title: 'Your place in numbers',
    text: "Rain on that day, the whole month's total, how the month compares with its 1971–2020 normal, and how many rainy days it had.",
  },
  {
    target: 'scales',
    title: 'Zoom out',
    text: 'The same day for the district, the state and all of India. Click a card to open it.',
  },
  {
    target: 'save',
    title: 'Save places',
    text: "Keep the places you check often one tap away. They're saved only in this browser.",
  },
  {
    target: 'nav',
    title: 'More views',
    text: 'Trends shows 125 years of history for this place. Map shows rain across India for any day, month or year. Calendar jumps to dates. About explains the sources.',
  },
  {
    target: null,
    title: 'Good to know',
    text: 'Each number is the average over a ~27 km grid cell, not a single rain gauge. A "day" is the 24 hours ending 8:30 am IST, so evening rain appears under the next day. Replay this tour any time with the ? button.',
  },
];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Side = 'below' | 'above' | 'right' | 'left' | 'center' | 'overlap';

/**
 * Place a card of size `card` next to `target` inside a viewport `vp`.
 * Tries below, above, right, left (first that fits entirely, `gap` from the target and `margin`
 * from the viewport edges). If none fits it uses the side with most room and clamps, which may
 * overlap the target ('overlap'). A null target gives a centred card.
 */
export function placeCard(
  target: Rect | null,
  card: { w: number; h: number },
  vp: { w: number; h: number },
  gap = 14,
  margin = 12,
): { x: number; y: number; side: Side } {
  const clampX = (x: number) => Math.max(margin, Math.min(vp.w - margin - card.w, x));
  const clampY = (y: number) => Math.max(margin, Math.min(vp.h - margin - card.h, y));
  if (!target) return { x: clampX((vp.w - card.w) / 2), y: clampY((vp.h - card.h) / 2), side: 'center' };

  const t = target;
  const cx = t.x + t.w / 2 - card.w / 2, cy = t.y + t.h / 2 - card.h / 2;
  const room = {
    below: vp.h - margin - (t.y + t.h + gap),
    above: t.y - gap - margin,
    right: vp.w - margin - (t.x + t.w + gap),
    left: t.x - gap - margin,
  };
  const fitsW = card.w <= vp.w - 2 * margin, fitsH = card.h <= vp.h - 2 * margin;
  if (room.below >= card.h && fitsW) return { x: clampX(cx), y: t.y + t.h + gap, side: 'below' };
  if (room.above >= card.h && fitsW) return { x: clampX(cx), y: t.y - gap - card.h, side: 'above' };
  if (room.right >= card.w && fitsH) return { x: t.x + t.w + gap, y: clampY(cy), side: 'right' };
  if (room.left >= card.w && fitsH) return { x: t.x - gap - card.w, y: clampY(cy), side: 'left' };

  // Nothing fits cleanly: use the vertical side with more room and keep the card on screen.
  const y = room.below >= room.above ? t.y + t.h + gap : t.y - gap - card.h;
  return { x: clampX(cx), y: clampY(y), side: 'overlap' };
}

/** True if two rects intersect (used by tests and to decide on scrolling). */
export const intersects = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

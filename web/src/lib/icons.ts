// Inline outline icons (24x24, Lucide-style geometry, ISC-licensed shapes), as path data only.

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const rect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

export const ICONS = {
  dashboard: [rect(3, 3, 7, 9, 1), rect(14, 3, 7, 5, 1), rect(14, 12, 7, 9, 1), rect(3, 16, 7, 5, 1)],
  chart: ['M3 3v16a2 2 0 0 0 2 2h16', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
  globe: [circle(11, 11, 8.5), 'M11 2.5a12.5 12.5 0 0 0 0 17 12.5 12.5 0 0 0 0-17', 'M2.5 11h17', circle(18, 18, 2.6), 'm19.9 19.9 2.1 2.1'],
  calendar: ['M8 2v4', 'M16 2v4', rect(3, 4, 18, 18, 2), 'M3 10h18'],
  info: [circle(12, 12, 10), 'M12 16v-4', 'M12 8h.01'],
  help: [circle(12, 12, 10), 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3', 'M12 17h.01'],
  plus: ['M5 12h14', 'M12 5v14'],
  search: [circle(11, 11, 8), 'm21 21-4.3-4.3'],
  check: ['M20 6 9 17l-5-5'],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  pin: ['M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0', circle(12, 10, 3)],
  droplets: [
    'M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z',
    'M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97',
  ],
  umbrella: ['M22 12a10.06 10.06 1 0 0-20 0Z', 'M12 12v8a2 2 0 0 0 4 0', 'M12 2v1'],
  percent: ['M19 5 5 19', circle(6.5, 6.5, 2.5), circle(17.5, 17.5, 2.5)],
  left: ['m15 18-6-6 6-6'],
  right: ['m9 18 6-6-6-6'],
  trend: ['M22 7 13.5 15.5 8.5 10.5 2 17', 'M16 7h6v6'],
  layers: ['M12.8 2.2a2 2 0 0 0-1.6 0L2.6 6.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0l8.6-3.9a1 1 0 0 0 0-1.8Z', 'm2 12 9.2 4.2a2 2 0 0 0 1.6 0L22 12', 'm2 17 9.2 4.2a2 2 0 0 0 1.6 0L22 17'],
  flag: ['M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.33 2q2 0 3.67-.8a.5.5 0 0 1 .7.46v10.3a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.53'],
  flash: ['M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z'],
  history: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 7v5l4 2'],
} satisfies Record<string, string[]>;

export type IconName = keyof typeof ICONS;

// ---------------------------------------------------------------- weather icons (outline + filled body)

/** Closed cloud body; `fill` draws it solid for the active day. */
const CLOUD = 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z';
const CLOUD_HIGH = 'M17.5 15H9.3a6 6 0 1 1 5.75-7.7h2.45a3.85 3.85 0 1 1 0 7.7Z';

export interface WxIcon {
  body: string[]; // closed shapes (filled when active)
  lines: string[]; // strokes only
}

export const WX: Record<string, WxIcon> = {
  none: { body: [circle(12, 12, 4)], lines: ['M12 2v2', 'M12 20v2', 'm4.93 4.93 1.41 1.41', 'm17.66 17.66 1.41 1.41', 'M2 12h2', 'M20 12h2', 'm6.34 17.66-1.41 1.41', 'm19.07 4.93-1.41 1.41'] },
  very_light: {
    body: ['M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z'],
    lines: ['M12 2v2', 'm4.93 4.93 1.41 1.41', 'M20 12h2', 'm19.07 4.93-1.41 1.41', 'M15.947 12.65a4 4 0 0 0-5.925-4.128'],
  },
  light: { body: [CLOUD_HIGH], lines: ['M8 18v1', 'M12 19v1', 'M16 18v1', 'M10 21.5v.5', 'M14 21.5v.5'] },
  moderate: { body: [CLOUD_HIGH], lines: ['M8 17.5v4', 'M12 18.5v4', 'M16 17.5v4'] },
  heavy: { body: [CLOUD_HIGH], lines: ['m12.5 15.5-2.5 3.5h4l-2.5 3.5', 'M7 17.5v3', 'M17 17.5v3'] },
  very_heavy: { body: [CLOUD_HIGH], lines: ['m12.5 15.5-2.5 3.5h4l-2.5 3.5', 'M6 17.5v4', 'M17 17.5v4', 'M19.5 17v2.5'] },
  extreme: { body: [CLOUD_HIGH], lines: ['m12.5 15.5-2.5 3.5h4l-2.5 3.5', 'M5 17.5v4', 'M7.5 17.5v3', 'M16.5 17.5v4', 'M19 17.5v3'] },
  nodata: { body: [CLOUD], lines: ['M3 3l18 18'] },
};

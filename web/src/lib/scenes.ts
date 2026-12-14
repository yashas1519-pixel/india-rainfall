// Background scenes (PLAN.md "Background that follows the rain").
// Each scene has an optional photo (null until photos are approved) plus a procedural fallback.

import type { Scene } from './domain';

export interface FxParams {
  clouds: number; // cloud cover 0..1
  dark: number; // cloud darkness 0..1
  sun: number; // sun glow / rays 0..1
  rain: number; // rain density 0..1
  speed: number; // rain fall speed multiplier
  lightning: number; // 0 or 1
}

export interface SceneDef {
  label: string;
  photo: string | null;
  sky: [string, string, string]; // top, mid, horizon
  glow: string; // horizon light
  sunGlow: string;
  fields: [string, string, string]; // far, mid, near
  margin: string; // the blurred margin around the frame
  scrim: number; // 0..1 darkening behind text
  dim: number; // backdrop brightness behind glass (lower = more contrast for white text)
  fx: FxParams;
}

export const SCENES: Record<Scene, SceneDef> = {
  sunny: {
    label: 'Sunny',
    photo: null,
    sky: ['#2a6d9e', '#5d9cc6', '#f0cf98'],
    glow: 'rgba(255, 214, 150, 0.75)',
    sunGlow: 'rgba(255, 242, 205, 0.95)',
    fields: ['#7f9d45', '#4f7a2b', '#2b4f1b'],
    margin: '#6f93a3',
    scrim: 0.6,
    dim: 0.8,
    fx: { clouds: 0.25, dark: 0, sun: 1, rain: 0, speed: 1, lightning: 0 },
  },
  partly: {
    label: 'Partly cloudy',
    photo: null,
    sky: ['#2f5f7c', '#6c94aa', '#e2cfa8'],
    glow: 'rgba(250, 214, 165, 0.55)',
    sunGlow: 'rgba(255, 238, 210, 0.55)',
    fields: ['#6f8f44', '#45702b', '#264a1a'],
    margin: '#67868f',
    scrim: 0.48,
    dim: 0.86,
    fx: { clouds: 0.6, dark: 0.15, sun: 0.45, rain: 0, speed: 1, lightning: 0 },
  },
  light: {
    label: 'Light rain',
    photo: null,
    sky: ['#3a5563', '#62808b', '#b4b8a6'],
    glow: 'rgba(222, 214, 186, 0.45)',
    sunGlow: 'rgba(230, 236, 236, 0.2)',
    fields: ['#5c7d3e', '#3b6128', '#213f17'],
    margin: '#5f7a80',
    scrim: 0.28,
    dim: 0.92,
    fx: { clouds: 0.85, dark: 0.4, sun: 0, rain: 0.3, speed: 0.85, lightning: 0 },
  },
  rain: {
    label: 'Rain',
    photo: null,
    sky: ['#1c3540', '#36545c', '#8a9486'],
    glow: 'rgba(205, 190, 150, 0.35)',
    sunGlow: 'rgba(200, 220, 220, 0.1)',
    fields: ['#4a6b35', '#2f5023', '#183214'],
    margin: '#53696e',
    scrim: 0.22,
    dim: 0.92,
    fx: { clouds: 1, dark: 0.7, sun: 0, rain: 0.65, speed: 1.1, lightning: 0 },
  },
  storm: {
    label: 'Thunderstorm',
    photo: null,
    sky: ['#0b2226', '#1b3c41', '#b78f68'],
    glow: 'rgba(232, 168, 104, 0.55)',
    sunGlow: 'rgba(160, 210, 210, 0.1)',
    fields: ['#3f6232', '#25451d', '#10260e'],
    margin: '#4c6467',
    scrim: 0.2,
    dim: 0.94,
    fx: { clouds: 1, dark: 1, sun: 0, rain: 1, speed: 1.3, lightning: 1 },
  },
};

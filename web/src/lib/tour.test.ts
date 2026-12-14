import { describe, expect, it } from 'vitest';
import { STEPS, intersects, placeCard, type Rect } from './tour';
import { firstVisitAction } from './tour-start';

describe('tour steps', () => {
  it('has 10 steps with unique targets, centred first and last', () => {
    expect(STEPS).toHaveLength(10);
    const targets = STEPS.map((s) => s.target).filter(Boolean);
    expect(new Set(targets).size).toBe(targets.length);
    expect(STEPS[0].target).toBeNull();
    expect(STEPS[9].target).toBeNull();
    for (const s of STEPS) {
      expect(s.title.length).toBeGreaterThan(3);
      expect(s.text.length).toBeGreaterThan(20);
    }
  });
});

describe('card placement', () => {
  const viewports = [
    { w: 375, h: 812 },
    { w: 1440, h: 900 },
  ];
  const cardFor = (vp: { w: number }) => ({ w: Math.min(360, vp.w - 24), h: 230 });
  const inside = (p: { x: number; y: number }, c: { w: number; h: number }, vp: { w: number; h: number }) =>
    p.x >= 12 - 1e-9 && p.y >= 12 - 1e-9 && p.x + c.w <= vp.w - 12 + 1e-9 && p.y + c.h <= vp.h - 12 + 1e-9;

  for (const vp of viewports) {
    const card = cardFor(vp);
    // small targets hugging every edge and corner, and some big ones
    const s = 46;
    const targets: Rect[] = [];
    for (const fx of [0, 0.5, 1])
      for (const fy of [0, 0.5, 1]) targets.push({ x: fx * (vp.w - s), y: fy * (vp.h - s), w: s, h: s });
    targets.push({ x: 0, y: 0, w: vp.w, h: 80 }, { x: 0, y: vp.h - 70, w: vp.w, h: 70 }, { x: 10, y: 10, w: 70, h: vp.h - 20 });
    targets.push({ x: 20, y: 100, w: vp.w - 40, h: vp.h - 200 }); // larger than the free space

    it(`stays inside a ${vp.w}×${vp.h} viewport for every target`, () => {
      for (const t of targets) expect(inside(placeCard(t, card, vp), card, vp)).toBe(true);
    });
    it(`does not cover small targets at ${vp.w}×${vp.h}`, () => {
      for (const t of targets.slice(0, 9)) {
        const p = placeCard(t, card, vp);
        expect(p.side).not.toBe('overlap');
        expect(intersects({ x: p.x, y: p.y, w: card.w, h: card.h }, t)).toBe(false);
      }
    });
    it(`centres a card with no target at ${vp.w}×${vp.h}`, () => {
      const p = placeCard(null, card, vp);
      expect(p.side).toBe('center');
      expect(p.x).toBeCloseTo((vp.w - card.w) / 2);
    });
  }

  it('prefers below, then above', () => {
    const vp = { w: 1440, h: 900 }, card = { w: 360, h: 200 };
    expect(placeCard({ x: 600, y: 50, w: 46, h: 46 }, card, vp).side).toBe('below');
    expect(placeCard({ x: 600, y: 800, w: 46, h: 46 }, card, vp).side).toBe('above');
    expect(placeCard({ x: 30, y: 100, w: 80, h: 760 }, card, vp).side).toBe('right');
    expect(placeCard({ x: 1300, y: 100, w: 120, h: 760 }, card, vp).side).toBe('left');
  });
});

describe('first-visit logic', () => {
  it('starts the tour on a clean first visit', () => expect(firstVisitAction('', false)).toBe('tour'));
  it('offers a toast when opened from a shared link', () => {
    expect(firstVisitAction('?lat=18.5&lon=73.8&date=2005-07-26', false)).toBe('toast');
    expect(firstVisitAction('?region=district:MH-pune', false)).toBe('toast');
  });
  it('does nothing once finished, skipped or dismissed', () => {
    expect(firstVisitAction('', true)).toBe('none');
    expect(firstVisitAction('?lat=1&lon=2', true)).toBe('none');
  });
});

// One shared full-screen <canvas> effects layer: drifting clouds, sun-ray shimmer,
// wind-angled rain streaks and lightning. Parameters ease toward their targets so scene
// changes blend (~700 ms). Pauses when the tab is hidden; static frame under reduced motion.

import type { FxParams } from './scenes';

const WIND = 0.2; // radians, slight angle
const REF_AREA = 1440 * 900;

interface Cloud {
  x: number; // 0..1 of width (can exceed for wrap)
  y: number; // 0..1 of height
  s: number; // scale
  v: number; // drift, widths per second
  sprite: number;
}
interface Drop {
  x: number;
  y: number;
  len: number;
  v: number;
  near: boolean;
}
interface Bolt {
  segs: number[][]; // polylines
  t0: number;
}

function rand(a: number, b: number) {
  return a + Math.random() * (b - a);
}

/** Soft cloud sprite: overlapping radial puffs on an offscreen canvas. */
function makeSprite(color: string, seed: number): HTMLCanvasElement {
  const w = 640, h = 260;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  let r = seed;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 26; i++) {
    const x = 90 + rnd() * (w - 180);
    const y = 110 + (rnd() - 0.4) * 70 - Math.sin((x / w) * Math.PI) * 40;
    const rad = 45 + rnd() * 75;
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, color.replace('A', '0.55'));
    grad.addColorStop(0.6, color.replace('A', '0.22'));
    grad.addColorStop(1, color.replace('A', '0'));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

export class Effects {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private cur: FxParams;
  private target: FxParams;
  private clouds: Cloud[] = [];
  private drops: Drop[] = [];
  private light: HTMLCanvasElement[] = [];
  private darkS: HTMLCanvasElement[] = [];
  private raf = 0;
  private last = 0;
  private t = 0;
  private bolt: Bolt | null = null;
  private flash = 0;
  private nextBolt = 0;
  private running = false;
  private ro: ResizeObserver;
  private reduced: boolean;
  private onVis = () => (document.hidden ? this.pause() : this.resume());

  constructor(private canvas: HTMLCanvasElement, initial: FxParams, reduced: boolean) {
    this.ctx = canvas.getContext('2d')!;
    this.cur = { ...initial };
    this.target = { ...initial };
    this.reduced = reduced;
    for (let i = 0; i < 3; i++) {
      this.light.push(makeSprite('rgba(255,255,255,A)', 17 + i * 101));
      this.darkS.push(makeSprite('rgba(14,38,44,A)', 17 + i * 101));
    }
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    document.addEventListener('visibilitychange', this.onVis);
    this.resize();
    this.resume();
  }

  set(p: FxParams) {
    this.target = { ...p };
    if (this.reduced) {
      this.cur = { ...p };
      this.draw(0);
    }
    if (p.lightning && !this.nextBolt) this.nextBolt = this.t + rand(1.2, 3);
  }

  setReduced(r: boolean) {
    this.reduced = r;
    this.pause();
    this.resume();
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    const scale = Math.min(2.2, Math.max(0.3, (this.w * this.h) / REF_AREA));
    // clouds
    const nc = Math.round(5 + 4 * Math.sqrt(scale));
    this.clouds = Array.from({ length: nc }, (_, i) => ({
      x: (i / nc) * 1.4 - 0.2 + rand(-0.05, 0.05),
      y: rand(-0.06, 0.34),
      s: rand(0.7, 1.4) * Math.max(0.6, this.w / 1440),
      v: rand(0.004, 0.011),
      sprite: i % 3,
    }));
    // rain pool sized to the viewport; density picks how many are drawn
    const nd = Math.round(900 * scale);
    this.drops = Array.from({ length: nd }, () => this.newDrop(true));
    if (this.reduced) this.draw(0);
  }

  private newDrop(anywhere: boolean): Drop {
    const near = Math.random() < 0.3;
    return {
      x: rand(-0.1 * this.w, this.w * 1.05),
      y: anywhere ? rand(-this.h, this.h) : rand(-this.h * 0.3, -20),
      len: near ? rand(18, 30) : rand(9, 17),
      v: near ? rand(1100, 1500) : rand(700, 1000),
      near,
    };
  }

  private pause() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private resume() {
    if (this.reduced) {
      this.draw(0);
      return;
    }
    if (this.running || document.hidden) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.step(dt);
      this.draw(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private step(dt: number) {
    this.t += dt;
    const k = 1 - Math.exp(-dt / 0.22);
    for (const key of Object.keys(this.cur) as (keyof FxParams)[]) this.cur[key] += (this.target[key] - this.cur[key]) * k;
    for (const c of this.clouds) {
      c.x += c.v * dt * (1 + this.cur.dark * 0.8);
      if (c.x > 1.25) c.x = -0.45;
    }
    const speed = this.cur.speed;
    const tan = Math.tan(WIND);
    for (const d of this.drops) {
      d.y += d.v * speed * dt;
      d.x += d.v * speed * dt * tan;
      if (d.y > this.h + 30 || d.x > this.w + 40) Object.assign(d, this.newDrop(false));
    }
    // lightning
    if (this.target.lightning > 0.5) {
      if (this.t >= this.nextBolt) {
        this.bolt = { segs: this.makeBolt(), t0: this.t };
        this.flash = 1;
        this.nextBolt = this.t + rand(3, 8);
      }
    } else this.nextBolt = 0;
    if (this.bolt && this.t - this.bolt.t0 > 0.15) this.bolt = null;
    this.flash = Math.max(0, this.flash - dt / 0.22);
  }

  private makeBolt(): number[][] {
    const x0 = rand(0.12, 0.88) * this.w;
    const y1 = this.h * rand(0.5, 0.62);
    const lines: number[][] = [];
    const walk = (x: number, y: number, yEnd: number, spread: number, depth: number) => {
      const pts = [x, y];
      while (y < yEnd) {
        y += rand(8, 22);
        x += rand(-spread, spread);
        pts.push(x, y);
        if (depth < 2 && Math.random() < 0.08) walk(x, y, y + rand(40, 120), spread * 0.8, depth + 1);
      }
      lines.push(pts);
    };
    walk(x0, rand(0, 0.08) * this.h, y1, 12, 0);
    return lines;
  }

  private draw(_dt: number) {
    const { ctx, w, h, cur } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // sun rays (shimmer)
    if (cur.sun > 0.02) {
      const sx = w * 0.6, sy = h * 0.13;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(sx, sy);
      ctx.rotate(this.t * 0.015);
      const n = 14, R = Math.max(w, h) * 0.9;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const alpha = cur.sun * (0.035 + 0.03 * Math.sin(this.t * 0.6 + i * 1.7));
        const g = ctx.createLinearGradient(0, 0, Math.cos(a) * R, Math.sin(a) * R);
        g.addColorStop(0, `rgba(255,240,200,${alpha * 2})`);
        g.addColorStop(1, 'rgba(255,240,200,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, R, a - 0.05, a + 0.05);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // clouds
    if (cur.clouds > 0.02) {
      for (const c of this.clouds) {
        const sw = 640 * c.s, sh = 260 * c.s;
        const x = c.x * w - sw / 2, y = c.y * h - sh / 2;
        const lightA = cur.clouds * (1 - cur.dark) * 0.75;
        const darkA = cur.clouds * cur.dark * 0.95;
        if (lightA > 0.01) {
          ctx.globalAlpha = lightA;
          ctx.drawImage(this.light[c.sprite], x, y, sw, sh);
        }
        if (darkA > 0.01) {
          ctx.globalAlpha = darkA;
          ctx.drawImage(this.darkS[c.sprite], x, y, sw, sh);
        }
      }
      ctx.globalAlpha = 1;
    }

    // rain
    const n = Math.round(this.drops.length * cur.rain);
    if (n > 0) {
      const tan = Math.tan(WIND);
      for (const near of [false, true]) {
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const d = this.drops[i];
          if (d.near !== near) continue;
          const len = d.len * (0.7 + 0.3 * cur.speed);
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x - len * tan, d.y - len);
        }
        ctx.strokeStyle = near ? 'rgba(235,245,250,0.42)' : 'rgba(220,235,240,0.24)';
        ctx.lineWidth = near ? 1.4 : 0.9;
        ctx.stroke();
      }
    }

    // lightning: bolt ~150 ms + brief flash
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(225,240,255,${0.28 * this.flash * this.flash})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.bolt) {
      const age = this.t - this.bolt.t0;
      const flicker = age < 0.05 ? 1 : age < 0.08 ? 0.45 : 0.9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const [width, color] of [
        [7, `rgba(170,205,255,${0.22 * flicker})`],
        [3, `rgba(210,230,255,${0.5 * flicker})`],
        [1.3, `rgba(255,255,255,${flicker})`],
      ] as const) {
        ctx.strokeStyle = color;
        this.bolt.segs.forEach((pts, i) => {
          ctx.lineWidth = i === this.bolt!.segs.length - 1 ? width : width * 0.6;
          ctx.beginPath();
          ctx.moveTo(pts[0], pts[1]);
          for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
          ctx.stroke();
        });
      }
    }
  }

  destroy() {
    this.pause();
    this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.onVis);
  }
}

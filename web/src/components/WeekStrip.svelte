<script lang="ts">
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import { INTENSITY_LABEL, MONTHS_SHORT, WEEKDAYS_SHORT, dateFromIndex, fmtMm, formatDate, intensityOf, weekday } from '../lib/domain';
  import WeatherIcon from './WeatherIcon.svelte';

  let { week, onpick, onstep }: { week: { day: number; mm: number | null }[]; onpick: (day: number) => void; onstep: (n: number) => void } =
    $props();

  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const vals = $derived(week.map((w) => w.mm ?? 0));
  const tw = new Tween<number[]>([0, 0, 0, 0, 0, 0, 0], { duration: reduced ? 0 : 520, easing: cubicOut });
  $effect(() => {
    tw.target = vals;
  });

  let canvas: HTMLCanvasElement;
  let box: HTMLDivElement;
  let w = $state(0);
  let h = $state(0);
  let scroller: HTMLDivElement;

  /** Monotone cubic (Fritsch–Carlson) through the points, extended flat to both edges. */
  function wavePath(ctx: CanvasRenderingContext2D, xs: number[], ys: number[], width: number) {
    const n = xs.length;
    const dx: number[] = [], m: number[] = [], t: number[] = new Array(n);
    for (let i = 0; i < n - 1; i++) {
      dx[i] = xs[i + 1] - xs[i];
      m[i] = (ys[i + 1] - ys[i]) / dx[i];
    }
    t[0] = m[0] / 2;
    t[n - 1] = m[n - 2] / 2;
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
    ctx.moveTo(0, ys[0] - t[0] * xs[0] * 0.5);
    ctx.quadraticCurveTo(xs[0] * 0.5, ys[0] - t[0] * xs[0] * 0.5, xs[0], ys[0]);
    for (let i = 0; i < n - 1; i++) {
      const h3 = dx[i] / 3;
      ctx.bezierCurveTo(xs[i] + h3, ys[i] + t[i] * h3, xs[i + 1] - h3, ys[i + 1] - t[i + 1] * h3, xs[i + 1], ys[i + 1]);
    }
    const tail = width - xs[n - 1];
    ctx.quadraticCurveTo(xs[n - 1] + tail * 0.5, ys[n - 1] + t[n - 1] * tail * 0.5, width, ys[n - 1] + t[n - 1] * tail * 0.5);
  }

  $effect(() => {
    const ro = new ResizeObserver(() => {
      w = box.clientWidth;
      h = box.clientHeight;
    });
    ro.observe(box);
    return () => ro.disconnect();
  });

  $effect(() => {
    const cur = tw.current;
    if (!canvas || w < 10 || h < 10) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(5, ...cur);
    const top = 16, bot = 14;
    const xs = cur.map((_, i) => ((i + 0.5) / 7) * w);
    // sqrt keeps a 2 mm day visible next to a 200 mm day
    const ys = cur.map((v) => top + (1 - Math.sqrt(Math.max(0, v) / max)) * (h - top - bot));

    // soft fill under the curve
    ctx.beginPath();
    wavePath(ctx, xs, ys, w);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, top, 0, h);
    fill.addColorStop(0, 'rgba(255,255,255,0.14)');
    fill.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = fill;
    ctx.fill();

    // glowing line
    ctx.beginPath();
    wavePath(ctx, xs, ys, w);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.shadowColor = 'rgba(255,255,255,0.9)';
    ctx.shadowBlur = 10;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // glowing dot on the selected (centre) day
    const x = xs[3], y = ys[3];
    const g = ctx.createRadialGradient(x, y, 0, x, y, 22);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, Math.PI * 2);
    ctx.fill();
  });

  $effect(() => {
    void week;
    if (scroller && scroller.scrollWidth > scroller.clientWidth) scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
  });

  // swipe to move day by day (unless the strip is horizontally scrollable, as on phones)
  let sx = 0, sy = 0, tracking = false;
  function down(e: PointerEvent) {
    if (e.pointerType === 'mouse') return;
    tracking = scroller.scrollWidth <= scroller.clientWidth + 2;
    sx = e.clientX;
    sy = e.clientY;
  }
  function up(e: PointerEvent) {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) onstep(dx < 0 ? 1 : -1);
  }

  const label = (wd: { day: number; mm: number | null }) =>
    `${WEEKDAYS_SHORT[weekday(wd.day)]} ${formatDate(wd.day, 'long')}: ` +
    (wd.mm == null ? 'no data' : `${fmtMm(wd.mm)} mm, ${INTENSITY_LABEL[intensityOf(wd.mm)].toLowerCase()}`);
  const shown = (k: number) => {
    const v = tw.current[k] ?? 0;
    return v >= 100 ? Math.round(v).toString() : v.toFixed(1);
  };
</script>

<div class="scroller" bind:this={scroller}>
  <div class="week" role="group" aria-label="Seven days around the selected date" onpointerdown={down} onpointerup={up}>
    <div class="wave" bind:this={box} aria-hidden="true">
      <canvas bind:this={canvas}></canvas>
      <div class="beam"></div>
    </div>
    {#each week as wd, k (k)}
      {@const active = k === 3}
      {@const dt = dateFromIndex(wd.day)}
      <button class="day" class:active aria-current={active ? 'date' : undefined} aria-label={label(wd)} onclick={() => onpick(wd.day)}>
        <span class="val">
          <span class="amt"><span class="num tabular">{wd.mm == null ? '—' : shown(k)}</span></span>
          <WeatherIcon mm={wd.mm} size={active ? 26 : 22} filled={active} />
        </span>
        <span class="wd">
          <span class="name">{WEEKDAYS_SHORT[weekday(wd.day)]}</span>
          <span class="dd tabular">{dt.d} {MONTHS_SHORT[dt.m - 1]}</span>
        </span>
      </button>
    {/each}
  </div>
</div>

<style>
  .scroller {
    width: 100%;
  }
  .week {
    position: relative;
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    height: clamp(190px, 31cqh, 270px);
    touch-action: pan-y;
    user-select: none;
  }
  .wave {
    position: absolute;
    left: 0;
    right: 0;
    top: 34%;
    bottom: 26%;
    pointer-events: none;
  }
  canvas {
    width: 100%;
    height: 100%;
    display: block;
  }
  /* thin vertical light beam through the selected (centre) day */
  .beam {
    position: absolute;
    left: calc(100% * 3.5 / 7 - 1px);
    width: 2px;
    top: -42%;
    bottom: -18%;
    background: linear-gradient(180deg, transparent, rgba(255, 255, 255, 0.85) 45%, rgba(255, 255, 255, 0.85) 60%, transparent);
    box-shadow: 0 0 14px 3px rgba(255, 255, 255, 0.28);
  }
  .day {
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    padding: 6px 2px 8px;
    border-radius: 18px;
    color: var(--text-3);
    transition:
      color 0.25s,
      background-color 0.25s;
  }
  .day:hover {
    color: #fff;
    background: rgba(255, 255, 255, 0.06);
  }
  .day.active {
    color: #fff;
  }
  /* number + icon side by side like the reference; if a column is too narrow
     (3-digit values on small screens) the icon wraps under the number instead of overlapping the next day */
  .val {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    column-gap: 7px;
    row-gap: 2px;
    max-width: 100%;
  }
  .amt {
    display: inline-flex;
    align-items: baseline;
    gap: 3px;
    white-space: nowrap;
  }
  .num {
    font-size: clamp(22px, 2.3cqw, 40px);
    font-weight: 500;
    letter-spacing: -0.03em;
  }
  .active .num {
    font-weight: 700;
  }
  .wd {
    display: flex;
    flex-direction: column;
    align-items: center;
    line-height: 1.15;
  }
  .name {
    font-size: 20px;
    font-weight: 500;
  }
  .active .name {
    font-weight: 700;
  }
  .dd {
    font-size: 12px;
    opacity: 0.75;
  }

  @media (max-width: 767px) {
    .scroller {
      overflow-x: auto;
      scroll-snap-type: x proximity;
      scrollbar-width: none;
      margin: 0 -14px;
      padding: 0 14px;
    }
    .scroller::-webkit-scrollbar {
      display: none;
    }
    .week {
      min-width: 720px;
      height: 200px;
    }
    .num {
      font-size: 26px;
    }
    .name {
      font-size: 17px;
    }
  }
</style>

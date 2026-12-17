<script lang="ts">
  // Average rainy days per year, 1901 to the latest year, for All India, a state or a district: one bar a year, a
  // 10-year average line, the selected year highlighted. Hover for the value, click a bar to show that year's map.
  import { movingAverage, START_YEAR } from '../lib/domain';

  let { values, year, name, onpick }: { values: (number | null)[]; year: number; name: string; onpick: (y: number) => void } = $props();

  let W = $state(0);
  const H = 220, PL = 34, PR = 6, PT = 10, PB = 24;
  const n = $derived(values.length);
  const lastYear = $derived(START_YEAR + n - 1);
  const ma = $derived(movingAverage(values, 10, 5));
  const top = $derived.by(() => {
    let m = 10;
    for (const v of values) if (v != null && v > m) m = v;
    for (const step of [20, 25, 50]) if (Math.ceil((m * 1.08) / step) <= 6) return Math.ceil((m * 1.08) / step) * step;
    return Math.ceil(m / 50) * 50;
  });
  const ticks = $derived.by(() => {
    const step = top / (top % 4 === 0 && top / 4 >= 10 ? 4 : top % 5 === 0 ? 5 : 4);
    return Array.from({ length: Math.round(top / step) + 1 }, (_, k) => Math.round(k * step));
  });
  const colW = $derived(Math.max(1, (W - PL - PR) / Math.max(1, n)));
  const xOf = (k: number) => PL + k * colW;
  const yOf = (v: number) => PT + (H - PT - PB) * (1 - v / top);
  const barW = $derived(Math.max(1, colW - Math.min(2, colW * 0.3)));
  const r = $derived(Math.min(2, barW / 2));
  const labelYears = $derived(
    W < 420 ? [1901, 1950, 2000, lastYear] : [1901, 1925, 1950, 1975, 2000, lastYear].filter((y, k, a) => k === a.length - 1 || lastYear - y >= 8),
  );

  /** Bar with a rounded top, anchored to the baseline. */
  function barPath(k: number, v: number) {
    const x = xOf(k) + (colW - barW) / 2, y0 = yOf(0), y = yOf(v), rr = Math.min(r, (y0 - y) / 2);
    return `M${x} ${y0}V${y + rr}q0 ${-rr} ${rr} ${-rr}h${barW - 2 * rr}q${rr} 0 ${rr} ${rr}V${y0}Z`;
  }
  const maPath = $derived.by(() => {
    let d = '', pen = false;
    ma.forEach((v, k) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${(xOf(k) + colW / 2).toFixed(1)} ${yOf(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  });

  let hover = $state<number | null>(null);
  const shown = $derived(hover ?? year - START_YEAR);
  const tipText = $derived.by(() => {
    const k = shown;
    if (k < 0 || k >= n) return null;
    const v = values[k], m = ma[k];
    return `${START_YEAR + k}: ${v == null ? 'no data' : `${v.toFixed(1)} rainy days`}${m != null ? ` · 10-yr avg ${m.toFixed(1)}` : ''}`;
  });
  function pick(e: PointerEvent | MouseEvent, click = false) {
    const svg = e.currentTarget as SVGSVGElement;
    const box = svg.getBoundingClientRect();
    const k = Math.floor((e.clientX - box.left - PL) / colW);
    const ok = k >= 0 && k < n;
    hover = ok ? k : null;
    if (click && ok && values[k] != null) onpick(START_YEAR + k);
  }
</script>

<section class="panel glass rainy-chart" aria-labelledby="rainy-chart-title">
  <h2 id="rainy-chart-title">Rainy days per year · {name}, {START_YEAR}–{lastYear}</h2>
  <p class="sub" aria-live="polite">
    <span class="tabular">{tipText ?? ''}</span>{#if hover == null}<span class="hint">{' · click a bar to map that year'}</span>{/if}
  </p>
  <div class="plot" bind:clientWidth={W}>
    {#if W > 0}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <svg
        width={W}
        height={H}
        role="img"
        aria-label="Average rainy days per year in {name}, {START_YEAR} to {lastYear}, with a 10-year average. {year} is highlighted."
        onpointermove={(e) => pick(e)}
        onpointerleave={() => (hover = null)}
        onclick={(e) => pick(e, true)}
      >
        {#each ticks as t}
          <line class="grid" x1={PL} x2={W - PR} y1={yOf(t)} y2={yOf(t)} />
          <text class="axis" x={PL - 6} y={yOf(t) + 4} text-anchor="end">{t}</text>
        {/each}
        {#if year >= START_YEAR && year <= lastYear}
          <rect class="sel-band" x={xOf(year - START_YEAR)} y={PT} width={colW} height={H - PT - PB} />
        {/if}
        {#each values as v, k}
          {#if v != null && v > 0}
            <path class="bar" class:active={k === year - START_YEAR} class:hot={k === hover} d={barPath(k, v)} />
          {/if}
        {/each}
        <path class="ma" d={maPath} />
        {#each labelYears as y, i}
          {@const edge = i === 0 ? 'start' : i === labelYears.length - 1 ? 'end' : 'middle'}
          <text class="axis" class:cur={y === year} x={edge === 'start' ? xOf(y - START_YEAR) : edge === 'end' ? xOf(y - START_YEAR) + colW : xOf(y - START_YEAR) + colW / 2} y={H - 6} text-anchor={edge}>{y}</text>
        {/each}
      </svg>
    {/if}
  </div>
  <div class="legend" aria-hidden="true">
    <span><i class="sw bar-sw"></i>Average rainy days in the year</span>
    <span><i class="sw ma-sw"></i>10-year average</span>
  </div>
  <table class="sr-only">
    <caption>Average rainy days per year, {name}</caption>
    <thead><tr><th>Year</th><th>Rainy days</th><th>10-year average</th></tr></thead>
    <tbody>
      {#each values as v, k}<tr><td>{START_YEAR + k}</td><td>{v == null ? '—' : v.toFixed(1)}</td><td>{ma[k] == null ? '—' : ma[k]!.toFixed(1)}</td></tr>{/each}
    </tbody>
  </table>
</section>

<style>
  .rainy-chart {
    padding: 18px 20px 14px;
  }
  h2 {
    font-size: 20px;
    font-weight: 600;
  }
  .sub {
    margin-top: 4px;
    min-height: 1.4em;
  }
  .hint {
    color: var(--text-3);
  }
  .plot {
    margin-top: 8px;
    width: 100%;
    min-height: 220px;
  }
  svg {
    display: block;
    cursor: pointer;
    touch-action: pan-y;
  }
  .grid {
    stroke: rgba(255, 255, 255, 0.12);
  }
  .axis {
    fill: rgba(255, 255, 255, 0.72);
    font-size: 11px;
    font-family: var(--font);
  }
  .axis.cur {
    fill: #fff;
    font-weight: 700;
  }
  .sel-band {
    fill: rgba(255, 255, 255, 0.16);
  }
  .bar {
    fill: rgba(255, 255, 255, 0.42);
  }
  .bar.hot {
    fill: rgba(255, 255, 255, 0.7);
  }
  .bar.active {
    fill: rgba(255, 255, 255, 0.95);
  }
  .ma {
    fill: none;
    stroke: #ffd892;
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    margin-top: 8px;
    font-size: 12px;
    color: var(--text-2);
  }
  .legend span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .sw {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 3px;
  }
  .bar-sw {
    background: rgba(255, 255, 255, 0.55);
  }
  .ma-sw {
    height: 2px;
    background: #ffd892;
  }
  @media (max-width: 600px) {
    .rainy-chart {
      padding: 16px 12px 12px;
    }
  }
</style>

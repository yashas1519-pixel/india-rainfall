<script lang="ts">
  import type uPlotT from 'uplot';
  import * as data from '../lib/data';
  import { app, placeData, placeLabel } from '../lib/state.svelte';
  import { INTENSITY_LEGEND, intensityColor } from '../lib/colors';
  import {
    annualTotals, dateFromIndex, dayIndex, daysInMonth, daysInYear, DEPARTURE_LABEL, departureCategory, departurePct,
    fmtMm, fmtPct, formatDate, INTENSITY_LABEL, intensityOf, MISSING, MONTHS, MONTHS_SHORT, monthlyTotals, movingAverage,
    START_YEAR, valueAt, weekday, yearStats,
  } from '../lib/domain';

  const ready = $derived(placeData.status === 'ready' && !!placeData.series);
  const s = $derived(placeData.series);
  const sel = $derived(dateFromIndex(app.day));
  const year = $derived(sel.y);
  const hasYear = $derived(data.hasYear(year));
  const name = $derived(placeLabel(app.place));

  // ------------------------------------------------------------ (1) monthly bars vs normal
  const monthly = $derived(s && hasYear ? monthlyTotals(s, year) : Array<number | null>(12).fill(null));
  const normals = $derived(placeData.normals);
  const barMax = $derived.by(() => {
    let m = 10;
    for (let k = 0; k < 12; k++) m = Math.max(m, monthly[k] ?? 0, normals[k] ?? 0);
    return niceCeil(m * 1.08);
  });
  function niceCeil(v: number) {
    const p = 10 ** Math.floor(Math.log10(v));
    for (const f of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (f * p >= v) return f * p;
    return 10 * p;
  }
  const BW = 640, BH = 230, PL = 44, PR = 8, PT = 14, PB = 26;
  const colW = (BW - PL - PR) / 12;
  const yOf = (mm: number) => PT + (BH - PT - PB) * (1 - mm / barMax);
  const ticks = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => f * barMax));
  let hoverM = $state<number | null>(null);
  const tip = $derived.by(() => {
    if (hoverM == null) return null;
    const a = monthly[hoverM], n = normals[hoverM] ?? null;
    const pct = a != null ? departurePct(a, n) : null;
    return {
      m: hoverM,
      actual: a,
      normal: n,
      pct,
      cat: pct != null ? DEPARTURE_LABEL[departureCategory(pct)] : null,
    };
  });

  // ------------------------------------------------------------ stats line
  const ys = $derived(s && hasYear ? yearStats(s, year) : null);
  // Rainy days as on the Map: IMD's >= 2.5 mm on the raw data (pipeline/build_rainy_days.py). The 0.1 mm series would
  // also count raw 2.45–2.49 mm days. A region gets the area-weighted average of its cells' counts.
  let rainyYear = $state<{ key: string; v: number | null } | null>(null);
  const rainyKey = $derived(`${year}|${placeData.region ? `${placeData.region.kind}:${placeData.region.ref.code}` : placeData.cellId}`);
  $effect(() => {
    const key = rainyKey, y = year, id = placeData.cellId, reg = placeData.region;
    if (!data.meta.has_rainy_days || !hasYear) return;
    const done = (v: number | null) => { if (rainyKey === key) rainyYear = { key, v }; };
    if (reg) {
      data.loadRainyRegions().then((all) => done(data.rainyDaysOf(all, { kind: reg.kind, code: reg.ref.code })?.[y - START_YEAR] ?? null), () => done(null));
    } else if (id != null) {
      data.loadRainyDaysMap(y).then((v) => done(v[id] === MISSING ? null : v[id]), () => done(null));
    }
  });
  const rainyText = $derived.by(() => {
    if (!ys) return '—';
    if (!data.meta.has_rainy_days) return String(ys.rainyDays);
    if (rainyYear?.key !== rainyKey) return '…';
    const v = rainyYear.v;
    return v == null ? '—' : placeData.region ? v.toFixed(1) : String(v);
  });

  // ------------------------------------------------------------ (2) annual totals (uPlot)
  let chartEl = $state<HTMLDivElement>();
  let uplotLoaded = $state<typeof uPlotT | null>(null);
  let annualHover = $state<{ y: number; v: number | null; ma: number | null } | null>(null);

  $effect(() => {
    if (uplotLoaded) return;
    Promise.all([import('uplot'), import('uplot/dist/uPlot.min.css')]).then(([m]) => (uplotLoaded = m.default));
  });

  const annual = $derived.by(() => {
    if (!s) return null;
    const last = data.meta.last_year;
    const tot = annualTotals(s, last);
    const xs = tot.map((_, k) => START_YEAR + k);
    return { xs, tot, ma: movingAverage(tot, 10, 5) };
  });

  function jumpToYear(y: number) {
    const d = Math.min(sel.d, daysInMonth(y, sel.m));
    app.setDay(dayIndex(y, sel.m, d));
  }

  $effect(() => {
    const U = uplotLoaded, el = chartEl, A = annual, selY = year;
    if (!U || !el || !A) return;
    const css = getComputedStyle(el);
    const font = `11px ${css.fontFamily}`;
    const axis = {
      stroke: 'rgba(255,255,255,0.75)',
      font,
      grid: { stroke: 'rgba(255,255,255,0.1)', width: 1 },
      ticks: { stroke: 'rgba(255,255,255,0.18)', width: 1, size: 4 },
    };
    const selBand: uPlotT.Plugin = {
      hooks: {
        drawClear: (u: uPlotT) => {
          const x0 = u.valToPos(selY - 0.5, 'x', true), x1 = u.valToPos(selY + 0.5, 'x', true);
          const ctx = u.ctx;
          ctx.save();
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fillRect(x0, u.bbox.top, Math.max(2, x1 - x0), u.bbox.height);
          ctx.restore();
        },
      },
    };
    const opts: uPlotT.Options = {
      width: Math.max(200, el.clientWidth),
      height: Math.max(160, el.clientHeight || 220),
      padding: [8, 8, 0, 0],
      legend: { show: false },
      cursor: { points: { show: false }, y: false, drag: { x: false, y: false } },
      scales: { x: { time: false, range: [START_YEAR - 1, data.meta.last_year + 1] }, y: { range: (_u, _min, max) => [0, Math.max(100, max * 1.08)] } },
      axes: [
        { ...axis, values: (_u, vals) => vals.map((v) => String(v)), space: 50 },
        { ...axis, size: 52, values: (_u, vals) => vals.map((v) => (v >= 1000 ? `${(v / 1000).toLocaleString('en-IN')}k` : String(v))) },
      ],
      series: [
        {},
        {
          label: 'Annual total (mm)',
          stroke: 'rgba(255,255,255,0.42)',
          width: 0, // an inset stroke (even transparent) eats bars this narrow
          fill: 'rgba(255,255,255,0.42)',
          paths: U.paths.bars!({ size: [0.72, 8] }),
          points: { show: false },
        },
        { label: '10-year average', stroke: '#ffd892', width: 2, points: { show: false }, spanGaps: false },
      ],
      plugins: [selBand],
      hooks: {
        setCursor: [
          (u) => {
            const i = u.cursor.idx;
            annualHover = i == null ? null : { y: A.xs[i], v: A.tot[i], ma: A.ma[i] };
          },
        ],
      },
    };
    const u = new U(opts, [A.xs, A.tot, A.ma] as uPlotT.AlignedData, el);
    const onClick = () => {
      const i = u.cursor.idx;
      if (i != null) jumpToYear(A.xs[i]);
    };
    u.over.addEventListener('click', onClick);
    u.over.style.cursor = 'pointer';
    const ro = new ResizeObserver(() => u.setSize({ width: Math.max(200, el.clientWidth), height: Math.max(160, el.clientHeight || 220) }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.over.removeEventListener('click', onClick);
      u.destroy();
    };
  });

  // ------------------------------------------------------------ (3) calendar heat-map
  const CELL = 12, GAP = 2, HL = 26, HT = 16;
  const jan1 = $derived(dayIndex(year, 1, 1));
  const nYearDays = $derived(daysInYear(year));
  const lead = $derived(weekday(jan1));
  const heat = $derived(
    Array.from({ length: nYearDays }, (_, k) => {
      const day = jan1 + k, o = lead + k;
      const mm = s ? valueAt(s, day) : null;
      return {
        day,
        x: HL + Math.floor(o / 7) * (CELL + GAP),
        y: HT + (o % 7) * (CELL + GAP),
        mm,
        fill: mm == null ? null : intensityColor(Math.round(mm * 10)),
      };
    }),
  );
  const weeks = $derived(Math.ceil((lead + nYearDays) / 7));
  const HW = $derived(HL + weeks * (CELL + GAP));
  const HH = HT + 7 * (CELL + GAP);
  const monthLabels = $derived(
    MONTHS_SHORT.map((name, k) => ({ name, x: HL + Math.floor((lead + dayIndex(year, k + 1, 1) - jan1) / 7) * (CELL + GAP) })),
  );
  let hmFocus = $state<number | null>(null);
  let hmHover = $state<number | null>(null);
  const hmShown = $derived(hmHover ?? hmFocus);
  const hmInfo = $derived.by(() => {
    if (hmShown == null) return null;
    const mm = s ? valueAt(s, hmShown) : null;
    return `${formatDate(hmShown, 'long')}: ${mm == null ? 'no data' : `${fmtMm(mm)} mm · ${INTENSITY_LABEL[intensityOf(mm)]}`}`;
  });

  function openDay(d: number) {
    app.setDay(d);
    app.view = 'overview';
  }
  function hmKey(e: KeyboardEvent) {
    const cur = hmFocus ?? (app.day >= jan1 && app.day < jan1 + nYearDays ? app.day : jan1);
    const step: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    if (e.key in step) {
      e.preventDefault();
      hmFocus = Math.max(jan1, Math.min(jan1 + nYearDays - 1, cur + step[e.key]));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openDay(cur);
    }
  }
  const hmRect = $derived(hmFocus != null ? heat[hmFocus - jan1] : null);
</script>

<section class="view-trends" aria-labelledby="trends-title">
  <header class="top">
    <div>
      <h1 id="trends-title">Trends</h1>
      <p class="sub">{name} · {year}</p>
    </div>
    {#if ready && ys}
      <ul class="stats glass" aria-label="Year summary">
        <li><span class="k">Year total</span><span class="v tabular">{ys.total != null ? `${fmtMm(ys.total, 0)} mm` : `${ys.present} of ${ys.days} days`}</span></li>
        <li><span class="k">Rainy days</span><span class="v tabular" title={placeData.region ? 'Average over the grid cells in this area' : undefined}>{rainyText}</span></li>
        <li><span class="k">Heavy-rain days</span><span class="v tabular">{ys.heavyDays}</span></li>
        <li>
          <span class="k">Heaviest day</span>
          {#if ys.maxDay != null}
            <button class="v link tabular" type="button" onclick={() => openDay(ys.maxDay!)}>{fmtMm(ys.maxMm)} mm · {formatDate(ys.maxDay)}</button>
          {:else}<span class="v">—</span>{/if}
        </li>
      </ul>
    {/if}
  </header>

  {#if placeData.status === 'loading' || placeData.status === 'idle'}
    <div class="panel glass msg">Loading this place's 125-year record…</div>
  {:else if placeData.status === 'outside'}
    <div class="panel glass msg">This location is outside the IMD data grid. Pick a place in India.</div>
  {:else if placeData.status === 'error'}
    <div class="panel glass msg">{placeData.error || 'Could not load data for this place.'}</div>
  {:else}
    <div class="row">
      <div class="panel glass bars">
        <h2>Monthly rainfall, {year}</h2>
        <p class="sub">Bars: actual total · tick: 1971–2020 normal</p>
        {#if !hasYear}
          <p class="empty">No data for this year yet</p>
        {:else}
          <div class="chart-wrap">
            <svg viewBox="0 0 {BW} {BH}" role="img" aria-label="Monthly rainfall in {year} compared with normal">
              {#each ticks as t}
                <line x1={PL} x2={BW - PR} y1={yOf(t)} y2={yOf(t)} class="grid" />
                <text x={PL - 8} y={yOf(t) + 4} class="axis" text-anchor="end">{fmtMm(t, 0)}</text>
              {/each}
              {#each monthly as v, k}
                {@const x = PL + k * colW}
                {@const bw = colW * 0.56}
                {@const bx = x + (colW - bw) / 2}
                {#if v != null && v > 0}
                  <path
                    class="bar"
                    class:active={k === sel.m - 1}
                    d="M{bx} {yOf(0)}V{yOf(v) + Math.min(4, (yOf(0) - yOf(v)) / 2)}q0 -4 4 -4h{bw - 8}q4 0 4 4V{yOf(0)}Z"
                  />
                {/if}
                {#if normals[k] != null}
                  <line class="normal" x1={bx - 4} x2={bx + bw + 4} y1={yOf(normals[k]!)} y2={yOf(normals[k]!)} />
                {/if}
                <text x={x + colW / 2} y={BH - 8} class="axis" class:cur={k === sel.m - 1} text-anchor="middle">{MONTHS_SHORT[k][0]}<tspan class="wide">{MONTHS_SHORT[k].slice(1)}</tspan></text>
                <rect
                  role="presentation"
                  class="hit"
                  x={x}
                  y={PT}
                  width={colW}
                  height={BH - PT - PB}
                  onpointerenter={() => (hoverM = k)}
                  onpointerleave={() => (hoverM = null)}
                />
              {/each}
            </svg>
            {#if tip}
              <div class="tip glass" style:left="{((PL + (tip.m + 0.5) * colW) / BW) * 100}%">
                <strong>{MONTHS[tip.m]} {year}</strong>
                <span>Actual <b class="tabular">{tip.actual != null ? `${fmtMm(tip.actual)} mm` : 'incomplete'}</b></span>
                <span>Normal <b class="tabular">{tip.normal != null ? `${fmtMm(tip.normal)} mm` : 'n/a'}</b></span>
                {#if tip.pct != null}<span>{fmtPct(tip.pct)} · {tip.cat}</span>{/if}
              </div>
            {/if}
          </div>
          <div class="legend" aria-hidden="true">
            <span><i class="sw bar-sw"></i>Actual</span>
            <span><i class="sw normal-sw"></i>Normal (1971–2020)</span>
          </div>
          <table class="sr-only">
            <caption>Monthly rainfall {year}, mm</caption>
            <thead><tr><th>Month</th><th>Actual</th><th>Normal</th></tr></thead>
            <tbody>
              {#each monthly as v, k}<tr><td>{MONTHS[k]}</td><td>{fmtMm(v)}</td><td>{fmtMm(normals[k] ?? null)}</td></tr>{/each}
            </tbody>
          </table>
        {/if}
      </div>

      <div class="panel glass annual">
        <h2>Annual totals, {START_YEAR}–{data.meta.last_year}</h2>
        <p class="sub">
          {#if annualHover}
            <span class="tabular">{annualHover.y}: {annualHover.v != null ? `${fmtMm(annualHover.v, 0)} mm` : 'no data'}{annualHover.ma != null ? ` · 10-yr avg ${fmtMm(annualHover.ma, 0)} mm` : ''}</span>
          {:else}
            Click a year to jump to it
          {/if}
        </p>
        <div class="uplot-host" bind:this={chartEl} role="img" aria-label="Annual rainfall totals by year with 10-year moving average">
          {#if !uplotLoaded}<p class="empty">Loading chart…</p>{/if}
        </div>
        <div class="legend" aria-hidden="true">
          <span><i class="sw bar-sw"></i>Annual total</span>
          <span><i class="sw ma-sw"></i>10-year average</span>
        </div>
      </div>
    </div>

    <div class="panel glass heat">
      <div class="heat-head">
        <div>
          <h2>Every day of {year}</h2>
          <p class="sub" aria-live="polite">{hmInfo ?? 'Click a day to open it'}</p>
        </div>
        <div class="legend scale" aria-hidden="true">
          {#each INTENSITY_LEGEND as l}<span><i class="sw" style:background={l.color}></i>{l.label.replace(' rain', '')}</span>{/each}
        </div>
      </div>
      {#if !hasYear}
        <p class="empty">No data for this year yet</p>
      {:else}
        <div class="heat-scroll">
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
          <svg
            viewBox="0 0 {HW} {HH}"
            width={HW}
            height={HH}
            role="application"
            aria-label="Daily rainfall calendar for {year}. Arrow keys move, Enter opens the day."
            tabindex="0"
            onkeydown={hmKey}
            onblur={() => (hmFocus = null)}
            onpointerleave={() => (hmHover = null)}
          >
            <defs>
              <pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="4" stroke="rgba(255,255,255,0.25)" stroke-width="1" />
              </pattern>
            </defs>
            {#each monthLabels as l}<text class="axis" x={l.x} y={10}>{l.name}</text>{/each}
            {#each ['Mon', 'Wed', 'Fri'] as w, i}<text class="axis" x={0} y={HT + (1 + i * 2) * (CELL + GAP) + 9}>{w}</text>{/each}
            {#each heat as c (c.day)}
              <rect
                role="presentation"
                x={c.x}
                y={c.y}
                width={CELL}
                height={CELL}
                rx="3"
                fill={c.fill ?? 'url(#hatch)'}
                class="hd"
                class:sel={c.day === app.day}
                onpointerenter={() => (hmHover = c.day)}
                onclick={() => openDay(c.day)}
              />
            {/each}
            {#if hmRect}
              <rect class="focus" x={hmRect.x - 2} y={hmRect.y - 2} width={CELL + 4} height={CELL + 4} rx="4" />
            {/if}
          </svg>
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .view-trends {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    padding-right: 4px;
    text-shadow: var(--shadow-text);
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
  }
  h1 {
    font-size: 34px;
    font-weight: 500;
    letter-spacing: -0.02em;
  }
  .stats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 22px;
    list-style: none;
    margin: 0;
    padding: 10px 18px;
    border-radius: 18px;
  }
  .stats li {
    display: flex;
    flex-direction: column;
  }
  .k {
    font-size: 11.5px;
    color: var(--text-4);
  }
  .v {
    font-size: 15px;
    font-weight: 700;
  }
  .link {
    text-align: left;
    text-decoration: underline;
    text-decoration-color: rgba(255, 255, 255, 0.4);
    text-underline-offset: 3px;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 16px;
  }
  @media (max-width: 1000px) {
    .row {
      grid-template-columns: 1fr;
    }
  }
  .msg {
    font-size: 15px;
  }
  .empty {
    padding: 40px 0;
    text-align: center;
    color: var(--text-3);
  }
  .chart-wrap {
    position: relative;
    margin-top: 8px;
  }
  .chart-wrap svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }
  .grid {
    stroke: rgba(255, 255, 255, 0.12);
  }
  .axis {
    fill: rgba(255, 255, 255, 0.72);
    font-size: 11px;
    font-family: var(--font);
  }
  @media (max-width: 767px) {
    /* the 640-wide viewBox scales to ~0.5 on phones: keep labels legible */
    .axis {
      font-size: 19px;
    }
  }
  .axis.cur {
    fill: #fff;
    font-weight: 700;
  }
  .bar {
    fill: rgba(255, 255, 255, 0.42);
    transition: fill 0.2s;
  }
  .bar.active {
    fill: rgba(255, 255, 255, 0.92);
  }
  .normal {
    stroke: #ffd892;
    stroke-width: 2.5;
    stroke-linecap: round;
  }
  .hit {
    fill: transparent;
  }
  .hit:hover {
    fill: rgba(255, 255, 255, 0.06);
  }
  .tip {
    position: absolute;
    top: 0;
    transform: translate(-50%, -6px);
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 12px;
    border-radius: 12px;
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
    z-index: 2;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    margin-top: 10px;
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
  .normal-sw {
    height: 3px;
    background: #ffd892;
  }
  .ma-sw {
    height: 2px;
    background: #ffd892;
  }
  .annual {
    display: flex;
    flex-direction: column;
  }
  .uplot-host {
    position: relative;
    flex: 1;
    min-height: 220px;
    margin-top: 8px;
  }
  .uplot-host :global(.uplot) {
    font-family: var(--font);
  }
  .heat-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 10px;
  }
  .legend.scale {
    margin-top: 0;
    font-size: 11px;
  }
  .heat-scroll {
    margin-top: 12px;
    overflow-x: auto;
  }
  .heat-scroll svg {
    display: block;
    width: 100%;
    min-width: 640px;
    height: auto;
  }
  .hd {
    cursor: pointer;
    stroke: rgba(255, 255, 255, 0.06);
  }
  .hd:hover {
    stroke: #fff;
    stroke-width: 1;
  }
  .hd.sel {
    stroke: #fff;
    stroke-width: 2;
  }
  .focus {
    fill: none;
    stroke: #fff;
    stroke-width: 2;
  }
  .wide {
    display: inline;
  }
  @media (max-width: 600px) {
    .wide {
      display: none;
    }
  }
</style>

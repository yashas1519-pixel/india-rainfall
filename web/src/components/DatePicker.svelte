<script lang="ts">
  import { tick } from 'svelte';
  import * as data from '../lib/data';
  import { intensityColor } from '../lib/colors';
  import {
    dateFromIndex, dayIndex, daysInMonth, formatDate, fmtMm, INTENSITY_LABEL, intensityOf, MONTHS,
    START_YEAR, valueAt, weekday, type Series,
  } from '../lib/domain';

  let { value, onpick, series = null }: { value: number; onpick: (day: number) => void; series?: Series | null } = $props();

  const maxDay = $derived(data.meta.n_days - 1);
  const lastYear = $derived(data.meta.last_year);
  const years = $derived(Array.from({ length: lastYear - START_YEAR + 1 }, (_, k) => START_YEAR + k));

  let viewY = $state(1901);
  let viewM = $state(1);
  let focusDay = $state(0);
  let grid: HTMLDivElement;

  // Follow the bound value (pre: no flash of the wrong month on first paint).
  $effect.pre(() => {
    const { y, m } = dateFromIndex(value);
    viewY = y;
    viewM = m;
    focusDay = value;
  });

  const first = $derived(dayIndex(viewY, viewM, 1));
  const nDays = $derived(daysInMonth(viewY, viewM));
  const lead = $derived(weekday(first));
  const cells = $derived(
    Array.from({ length: nDays }, (_, k) => {
      const day = first + k;
      const mm = series ? valueAt(series, day) : null;
      const color = series && mm != null ? intensityColor(Math.round(mm * 10)) : null;
      return { day, d: k + 1, mm, color: color && mm! > 0 ? color : null, disabled: day < 0 || day > maxDay };
    }),
  );
  const yearHasData = $derived(data.hasYear(viewY));

  function setView(y: number, m: number) {
    if (y < START_YEAR) { y = START_YEAR; m = 1; }
    if (y > lastYear) { y = lastYear; m = 12; }
    viewY = y;
    viewM = m;
    // keep focus inside the visible month
    const { d } = dateFromIndex(focusDay);
    focusDay = clamp(dayIndex(y, m, Math.min(d, daysInMonth(y, m))));
  }
  const shiftMonth = (n: number) => {
    const t = viewY * 12 + (viewM - 1) + n;
    setView(Math.floor(t / 12), (t % 12) + 1);
  };
  const clamp = (d: number) => Math.max(0, Math.min(maxDay, d));

  async function moveFocus(d: number) {
    d = clamp(d);
    focusDay = d;
    const { y, m } = dateFromIndex(d);
    if (y !== viewY || m !== viewM) {
      viewY = y;
      viewM = m;
    }
    await tick();
    grid?.querySelector<HTMLButtonElement>(`[data-day="${d}"]`)?.focus();
  }

  function onKey(e: KeyboardEvent) {
    const { y, m, d } = dateFromIndex(focusDay);
    const dow = weekday(focusDay);
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowLeft': next = focusDay - 1; break;
      case 'ArrowRight': next = focusDay + 1; break;
      case 'ArrowUp': next = focusDay - 7; break;
      case 'ArrowDown': next = focusDay + 7; break;
      case 'Home': next = focusDay - dow; break;
      case 'End': next = focusDay + (6 - dow); break;
      case 'PageUp':
      case 'PageDown': {
        const t = y * 12 + (m - 1) + (e.key === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1);
        const ny = Math.floor(t / 12), nm = (t % 12) + 1;
        next = dayIndex(ny, nm, Math.min(d, daysInMonth(ny, nm)));
        break;
      }
      case 'Enter':
      case ' ':
        e.preventDefault();
        onpick(focusDay);
        return;
      default:
        return;
    }
    e.preventDefault();
    moveFocus(next);
  }

  const label = (c: { day: number; mm: number | null }) =>
    `${formatDate(c.day, 'long')}${c.mm != null ? `, ${fmtMm(c.mm)} mm, ${INTENSITY_LABEL[intensityOf(c.mm)]}` : series ? ', no data' : ''}`;
</script>

<div class="picker glass" role="group" aria-label="Choose a date">
  <div class="head">
    <button
      class="nav"
      type="button"
      aria-label="Previous month"
      disabled={viewY === START_YEAR && viewM === 1}
      onclick={() => shiftMonth(-1)}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
    </button>
    <label class="sr-only" for="dp-month">Month</label>
    <select id="dp-month" value={viewM} onchange={(e) => setView(viewY, +e.currentTarget.value)}>
      {#each MONTHS as name, k}<option value={k + 1}>{name}</option>{/each}
    </select>
    <label class="sr-only" for="dp-year">Year</label>
    <select id="dp-year" value={viewY} onchange={(e) => setView(+e.currentTarget.value, viewM)}>
      {#each years as y}<option value={y}>{y}{data.hasYear(y) ? '' : ' (no data)'}</option>{/each}
    </select>
    <button
      class="nav"
      type="button"
      aria-label="Next month"
      disabled={viewY === lastYear && viewM === 12}
      onclick={() => shiftMonth(1)}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
    </button>
  </div>

  <div class="dow" aria-hidden="true">
    {#each ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as w}<span>{w}</span>{/each}
  </div>

  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="grid" bind:this={grid} role="grid" aria-label="{MONTHS[viewM - 1]} {viewY}" tabindex="-1" onkeydown={onKey}>
    {#each { length: lead } as _}<span class="blank"></span>{/each}
    {#each cells as c (c.day)}
      <button
        type="button"
        class="day tabular"
        class:selected={c.day === value}
        class:wet={!!c.color}
        style:--c={c.color}
        data-day={c.day}
        tabindex={c.day === focusDay ? 0 : -1}
        disabled={c.disabled}
        aria-label={label(c)}
        aria-pressed={c.day === value}
        onclick={() => onpick(c.day)}
        onfocus={() => (focusDay = c.day)}
      >
        {c.d}
      </button>
    {/each}
  </div>

  {#if !yearHasData}
    <p class="note">No data for {viewY} yet.</p>
  {:else if series}
    <p class="note">Tint shows the rain that day here. Arrow keys move; PgUp/PgDn change month.</p>
  {/if}
</div>

<style>
  .picker {
    width: 300px;
    max-width: 100%;
    padding: 14px;
    border-radius: 22px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 10px;
  }
  .nav {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    flex: none;
    transition: background-color 0.2s;
  }
  .nav:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.2);
  }
  .nav:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .nav svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  select {
    flex: 1;
    min-width: 0;
    height: 32px;
    padding: 0 8px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.28);
    background: rgba(255, 255, 255, 0.12);
    font-size: 13px;
    font-weight: 500;
  }
  .dow,
  .grid {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 3px;
  }
  .dow span {
    text-align: center;
    font-size: 11px;
    color: var(--text-4);
    padding-bottom: 4px;
  }
  .grid:focus {
    outline: none;
  }
  .day {
    aspect-ratio: 1;
    border-radius: 10px;
    font-size: 13px;
    color: var(--text-2);
    position: relative;
    transition: background-color 0.15s;
  }
  .day.wet {
    background: color-mix(in srgb, var(--c) 42%, transparent);
    color: #fff;
  }
  .day:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.24);
  }
  .day.selected {
    background: rgba(255, 255, 255, 0.92);
    color: #0f2a30;
    font-weight: 700;
  }
  .day:disabled {
    opacity: 0.3;
    cursor: default;
  }
  .note {
    margin-top: 10px;
    font-size: 11.5px;
    color: var(--text-3);
  }
</style>

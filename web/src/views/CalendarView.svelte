<script lang="ts">
  import DatePicker from '../components/DatePicker.svelte';
  import * as data from '../lib/data';
  import { app, placeData, placeLabel } from '../lib/state.svelte';
  import { dateFromIndex, dayIndex, daysInMonth, fmtMm, formatDate, MONTHS, monthStats, valueAt } from '../lib/domain';

  const s = $derived(placeData.status === 'ready' ? placeData.series : null);
  const sel = $derived(dateFromIndex(app.day));
  const sameDay = (y: number) => {
    if (y < data.meta.first_year || y > data.meta.last_year) return null;
    return dayIndex(y, sel.m, Math.min(sel.d, daysInMonth(y, sel.m)));
  };

  interface Jump {
    label: string;
    day: number | null;
    note: string;
  }
  const mmNote = (d: number | null) => {
    if (d == null) return 'not available';
    const mm = s ? valueAt(s, d) : null;
    return `${formatDate(d)}${mm != null ? ` · ${fmtMm(mm)} mm` : s ? ' · no data' : ''}`;
  };
  const jumps = $derived.by((): Jump[] => {
    const wy = s && data.hasYear(sel.y) ? data.wettestDay(s, sel.y) : null;
    const wm = s && data.hasYear(sel.y) ? monthStats(s, sel.y, sel.m).maxDay : null;
    const last = sameDay(sel.y - 1), next = sameDay(sel.y + 1);
    const latest = data.lastDataDay();
    return [
      { label: `Wettest day of ${sel.y}`, day: wy, note: wy != null ? mmNote(wy) : 'no data for this year yet' },
      { label: `Wettest day of ${MONTHS[sel.m - 1]}`, day: wm, note: wm != null ? mmNote(wm) : 'no data for this month yet' },
      { label: 'Same day last year', day: last, note: mmNote(last) },
      { label: 'Same day next year', day: next, note: mmNote(next) },
      { label: 'Latest day with data', day: latest, note: mmNote(latest) },
    ];
  });

  function go(d: number) {
    app.setDay(d);
    app.view = 'overview';
  }
</script>

<section class="view-calendar" aria-labelledby="cal-title">
  <header>
    <h1 id="cal-title">Calendar</h1>
    <p class="sub">{placeLabel(app.place)} · {formatDate(app.day, 'long')}</p>
  </header>

  <div class="body">
    <DatePicker value={app.day} series={s} onpick={go} />

    <div class="panel glass jumps">
      <h2>Quick jumps</h2>
      <p class="sub">
        {#if placeData.status === 'loading'}Loading this place…{:else if placeData.status === 'outside'}This location is outside the data grid.{:else}Based on the rain at this place{/if}
      </p>
      <ul>
        {#each jumps as j}
          <li>
            <button type="button" class="jump" disabled={j.day == null} onclick={() => j.day != null && go(j.day)}>
              <span class="l">{j.label}</span>
              <span class="n tabular">{j.note}</span>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
            </button>
          </li>
        {/each}
      </ul>
      <p class="years sub">Years with data in this build: {data.meta.years_present.length} of {data.meta.last_year - data.meta.first_year + 1}</p>
    </div>
  </div>
</section>

<style>
  .view-calendar {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    text-shadow: var(--shadow-text);
  }
  h1 {
    font-size: 34px;
    font-weight: 500;
    letter-spacing: -0.02em;
  }
  .body {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    align-items: flex-start;
  }
  .jumps {
    flex: 1;
    min-width: 280px;
    max-width: 520px;
  }
  ul {
    list-style: none;
    margin: 12px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .jump {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr auto 18px;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 14px;
    text-align: left;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.14);
    transition: background-color 0.2s;
  }
  .jump:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.2);
  }
  .jump:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .l {
    font-weight: 500;
    font-size: 14px;
  }
  .n {
    font-size: 12.5px;
    color: var(--text-3);
  }
  .jump svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .years {
    margin-top: 12px;
  }
</style>

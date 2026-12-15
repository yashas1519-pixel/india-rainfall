<script lang="ts">
  // Averages for the Map's period (day, month or year): one row per state with All India first, or, when the Map is
  // zoomed to a state, one row per district with the state first. Sortable; CSV download. Series load only once the
  // table is near the screen.
  import * as data from '../lib/data';
  import { isPlaceholder } from '../lib/regions';
  import { DEPARTURE_COLORS, INTENSITY_COLORS } from '../lib/colors';
  import { dateFromIndex, DEPARTURE_LABEL, departureCategory, formatDate, INTENSITY_LABEL, intensityOf, MONTHS, toISODate, type Series } from '../lib/domain';
  import { periodValue, toCsv, type TablePeriod } from '../lib/stateTable';

  let { mode, day, area = null }: { mode: 'day' | 'month' | 'year'; day: number; area?: string | null } = $props();

  type Source = { code: string; name: string; s: Series; top?: boolean };
  let sources = $state.raw<Source[] | null>(null);
  let failed = $state(false);

  let section: HTMLElement;
  let near = $state(false);
  $effect(() => {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) near = true; }, { rootMargin: '400px' });
    io.observe(section);
    return () => io.disconnect();
  });

  const idx = data.regionIndex;
  const areaIdx = $derived(area && idx ? idx.states.findIndex((st) => st.code === area) : -1);
  const areaName = $derived(areaIdx >= 0 ? idx!.states[areaIdx].name : '');

  let token = 0;
  $effect(() => {
    if (!near) return;
    const t = ++token, a = areaIdx;
    sources = null;
    failed = false;
    const rows: Promise<Source>[] = [];
    if (a >= 0) {
      const st = idx!.states[a];
      rows.push(data.loadRegion({ kind: 'state', code: st.code }).then((s) => ({ code: st.code, name: st.name, s, top: true })));
      for (const d of idx!.districts) {
        if (d.state !== a || !(d.cells > 0) || isPlaceholder(d)) continue;
        rows.push(data.loadRegion({ kind: 'district', code: d.code }).then((s) => ({ code: d.code, name: d.name, s })));
      }
    } else {
      rows.push(data.loadIndia().then((s) => ({ code: 'IN', name: 'All India', s, top: true })));
      for (const st of idx?.states ?? []) {
        if (!(st.cells > 0)) continue; // Andaman & Nicobar and Lakshadweep: outside IMD's grid
        rows.push(data.loadRegion({ kind: 'state', code: st.code }).then((s) => ({ code: st.code, name: st.name, s })));
      }
    }
    Promise.all(rows).then(
      (r) => { if (t === token) sources = r; },
      () => { if (t === token) failed = true; },
    );
  });

  const sel = $derived(dateFromIndex(day));
  const period = $derived<TablePeriod>(mode === 'day' ? { kind: 'day', day } : mode === 'month' ? { kind: 'month', y: sel.y, m: sel.m } : { kind: 'year', y: sel.y });
  const label = $derived(mode === 'day' ? formatDate(day, 'long') : mode === 'month' ? `${MONTHS[sel.m - 1]} ${sel.y}` : `${sel.y}`);
  const np = data.meta.normal_period;
  const refLabel = $derived(
    mode === 'month' ? `Normal ${np[0]}–${np[1]}` : sel.y - 100 >= data.meta.first_year ? `Mean ${sel.y - 100}–${sel.y - 1}` : '100-year mean',
  );

  const rows = $derived(
    (sources ?? []).map((src) => ({ ...src, ...periodValue(src.s, period, np, data.latestYear()) })),
  );

  type Key = 'name' | 'value' | 'ref' | 'pct';
  let sortKey = $state<Key>('name');
  let asc = $state(true);
  function sortBy(k: Key) {
    if (sortKey === k) asc = !asc;
    else { sortKey = k; asc = k === 'name'; }
  }
  const sorted = $derived.by(() => {
    const body = rows.filter((r) => !r.top);
    const dir = asc ? 1 : -1;
    body.sort((a, b) => {
      if (sortKey === 'name') return dir * a.name.localeCompare(b.name);
      const x = a[sortKey], y = b[sortKey];
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1; // blanks last
      return dir * (x - y) || a.name.localeCompare(b.name);
    });
    return [...rows.filter((r) => r.top), ...body];
  });
  const arrow = (k: Key) => (sortKey === k ? (asc ? ' ↑' : ' ↓') : '');

  const mm = (v: number | null) => (v == null ? '—' : v.toFixed(1));
  const pctText = (p: number) => `${p > 0 ? '+' : p < 0 ? '−' : '±'}${Math.abs(p)}%`;
  const darkInk = new Set(['large_deficient', 'large_excess', 'no_rain']);

  function download() {
    const who = areaName ? 'District' : 'State';
    const head = mode === 'day'
      ? [who, `Rainfall ${toISODate(day)} (mm)`, 'IMD category']
      : [who, `Total ${label} (mm)`, `${refLabel} (mm)`, 'Departure (%)', 'Category'];
    const body = sorted.map((r) =>
      mode === 'day'
        ? [r.name, r.value == null ? null : +r.value.toFixed(1), r.value == null ? null : INTENSITY_LABEL[intensityOf(r.value)]]
        : [r.name, r.value == null ? null : +r.value.toFixed(1), r.ref == null ? null : +r.ref.toFixed(1), r.pct, r.pct == null ? null : DEPARTURE_LABEL[departureCategory(r.pct)]],
    );
    const stamp = mode === 'day' ? toISODate(day) : mode === 'month' ? toISODate(day).slice(0, 7) : String(sel.y);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(head, body)], { type: 'text/csv;charset=utf-8' }));
    a.download = area ? `district-rainfall-${area}-${stamp}.csv` : `state-rainfall-${stamp}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
</script>

<section id="state-averages" class="panel glass states" aria-labelledby="states-title" bind:this={section}>
  <header>
    <div>
      <h2 id="states-title">{areaName ? `District averages · ${areaName}` : 'State averages'} · {label}</h2>
      <p class="sub">
        Area-weighted average of the IMD grid cells in each {areaName ? 'district' : 'state'}, in mm.
        {#if mode === 'month'}Compared with each one's {np[0]}–{np[1]} normal for {MONTHS[sel.m - 1]}.{:else if mode === 'year'}Compared with each one's average over the 100 years before {sel.y}.{:else}A day is the 24 hours ending 08:30 IST.{/if}
      </p>
    </div>
    <button class="glass dl" type="button" onclick={download} disabled={!sources}>Download CSV</button>
  </header>

  {#if failed}
    <p class="sub">Could not load the state data.</p>
  {:else if !sources}
    <p class="sub">Loading {areaName ? `${areaName}'s districts` : 'state averages'}…</p>
  {:else}
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th><button type="button" onclick={() => sortBy('name')}>{areaName ? 'District' : 'State'}{arrow('name')}</button></th>
            <th class="num"><button type="button" onclick={() => sortBy('value')}>{mode === 'day' ? 'Rainfall' : 'Total'} (mm){arrow('value')}</button></th>
            {#if mode === 'day'}
              <th>IMD category</th>
            {:else}
              <th class="num"><button type="button" onclick={() => sortBy('ref')}>{refLabel} (mm){arrow('ref')}</button></th>
              <th><button type="button" onclick={() => sortBy('pct')}>Departure{arrow('pct')}</button></th>
            {/if}
          </tr>
        </thead>
        <tbody>
          {#each sorted as r (r.code)}
            <tr class:top={r.top}>
              <td>{r.name}</td>
              <td class="num tabular">{mm(r.value)}</td>
              {#if mode === 'day'}
                <td>
                  {#if r.value != null}
                    {@const k = intensityOf(r.value)}
                    <span class="pill" style:background={INTENSITY_COLORS[k]} class:dark={k !== 'none' && k !== 'very_light' && k !== 'light'}>{INTENSITY_LABEL[k]}</span>
                  {:else}—{/if}
                </td>
              {:else}
                <td class="num tabular">{mm(r.ref)}</td>
                <td>
                  {#if r.pct != null}
                    {@const c = departureCategory(r.pct)}
                    <span class="pill tabular" style:background={DEPARTURE_COLORS[c]} class:dark={darkInk.has(c)} title={DEPARTURE_LABEL[c]}>{pctText(r.pct)}<span class="cat"> · {DEPARTURE_LABEL[c]}</span></span>
                  {:else}—{/if}
                </td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="note">
      {#if areaName}Districts: the 2021 district set (geoBoundaries). {:else}Andaman &amp; Nicobar and Lakshadweep are outside IMD's rainfall grid. {/if}Click
      a column heading to sort.
    </p>
  {/if}
</section>

<style>
  .states {
    padding: 18px 20px;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 12px;
  }
  h2 {
    font-size: 20px;
    font-weight: 600;
  }
  .sub {
    margin-top: 4px;
    max-width: 70ch;
  }
  .dl {
    height: 36px;
    padding: 0 16px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .dl:disabled {
    opacity: 0.5;
  }
  .scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  th,
  td {
    padding: 7px 10px;
    text-align: left;
    border-bottom: 1px solid rgba(255, 255, 255, 0.14);
    white-space: nowrap;
  }
  th {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2);
    white-space: normal;
    vertical-align: bottom;
  }
  td:first-child {
    white-space: normal;
    min-width: 7em;
  }
  th button {
    font: inherit;
    color: inherit;
    padding: 0;
  }
  .num {
    text-align: right;
  }
  tr.top td {
    font-weight: 700;
    background: rgba(255, 255, 255, 0.08);
  }
  .pill {
    display: inline-block;
    line-height: 1.45;
    vertical-align: middle;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 12.5px;
    font-weight: 600;
    color: #10232a;
    text-shadow: none;
  }
  .pill.dark {
    color: #fff;
  }
  @media (max-width: 600px) {
    .states {
      padding: 16px 12px;
    }
    table {
      font-size: 13px;
    }
    th,
    td {
      padding: 6px 5px;
    }
    .cat {
      display: none; /* the chip colour gives the category; the full label is in the CSV and the tooltip */
    }
  }
  .note {
    margin-top: 10px;
    font-size: 12px;
    color: var(--text-3);
  }
</style>

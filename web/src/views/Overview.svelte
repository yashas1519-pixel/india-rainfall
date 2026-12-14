<script lang="ts">
  import * as data from '../lib/data';
  import { describeDay, yearRanges } from '../lib/describe';
  import {
    INTENSITY_HEADLINE, dateFromIndex, dayIndex, daysInMonth, fmtLatLon, formatDate, intensityOf, valueAt, type Series,
  } from '../lib/domain';
  import { cellLat, cellLon } from '../lib/grid';
  import type { RegionInfo } from '../lib/regions';
  import { app, india, placeData, related, subjectTitle } from '../lib/state.svelte';
  import PlaceCard from '../components/PlaceCard.svelte';
  import ScaleCard from '../components/ScaleCard.svelte';
  import WeekStrip from '../components/WeekStrip.svelte';

  const ymd = $derived(dateFromIndex(app.day));
  const yearOk = $derived(data.hasYear(ymd.y));
  // keep the previous selection's numbers on screen while the next file loads (no flash)
  const series = $derived(placeData.status === 'ready' || placeData.status === 'loading' ? placeData.series : null);
  const view = $derived(series ? data.dayView(series, app.day, placeData.normals) : null);
  const isRegion = $derived(!!app.place.region);
  const subject = $derived.by(() => {
    void placeData.region;
    return subjectTitle();
  });
  const name = $derived(subject.title);

  const headline = $derived.by((): [string, string] => {
    if (placeData.status === 'outside') return ['Outside', 'the data area'];
    if (placeData.noData) return ['No IMD', 'grid data here'];
    if (placeData.status === 'error') return ['Data', 'not available'];
    if (!yearOk || (view && view.mm == null)) return ['No data', 'for this year yet'];
    if (!view) return ['Loading', '…'];
    return INTENSITY_HEADLINE[intensityOf(view.mm!)];
  });

  const description = $derived.by(() => {
    if (placeData.status === 'outside')
      return `${name} is more than 0.75° from any IMD land cell. Search for a place in India, or pick a cell on the map.`;
    if (placeData.noData)
      return `${name} is not covered by IMD's 0.25° land grid (common for small islands), so there is no rainfall average for it. Try a nearby mainland district or the All-India figure.`;
    if (placeData.status === 'error') return placeData.error;
    if (!yearOk || (view && view.mm == null))
      return `IMD's gridded rainfall for ${ymd.y} isn't in this build yet. Years available: ${yearRanges(data.meta.years_present)}.`;
    if (!view) return ' ';
    return describeDay(name, app.day, view, isRegion);
  });

  const cellText = $derived.by(() => {
    const r = placeData.region;
    if (isRegion && r) {
      const n = r.ref.cells;
      const where = r.kind === 'district' ? `${subject.sub} · ` : '';
      return n ? `${where}Area average of ${n} grid cell${n === 1 ? '' : 's'}` : `${where}No IMD grid cells`;
    }
    if (placeData.cellId != null)
      return `Grid cell ${fmtLatLon(cellLat(data.grid, placeData.cellId), cellLon(data.grid, placeData.cellId))} · ~27 km average`;
    return placeData.status === 'outside' ? 'No IMD land cell within 0.75°' : ' ';
  });

  const week = $derived(
    view?.week ?? Array.from({ length: 7 }, (_, k) => ({ day: app.day - 3 + k, mm: null as number | null })),
  );

  const mmOf = (s: Series | null | undefined) => (s ? valueAt(s, app.day) : null);
  const indiaMm = $derived(mmOf(india.series));
  const indiaNote = $derived(india.status === 'missing' ? 'Not available yet' : india.status === 'ready' ? 'No data for this day' : 'Loading…');
  const regionsOn = $derived(!!data.meta?.has_regions && !!data.regionIndex);

  const open = (r: RegionInfo) => app.selectRegion(r);
  const warm = (r: RegionInfo) => r.ref.cells && data.prefetchRegion({ kind: r.kind, code: r.ref.code });

  // Same day last year (for region selections)
  const lastYear = $derived.by(() => {
    const y = ymd.y - 1;
    if (y < data.meta.first_year) return null;
    const d = dayIndex(y, ymd.m, Math.min(ymd.d, daysInMonth(y, ymd.m)));
    return { day: d, mm: series ? valueAt(series, d) : null };
  });

  // Wettest cell of the selected region that day (one maps/daily file, shared with the Map view's cache)
  let wettest = $state<{ id: number; mm: number } | null | 'loading' | 'none'>('loading');
  $effect(() => {
    const r = isRegion ? placeData.region : null;
    const day = app.day;
    if (!r || !r.ref.cells) {
      wettest = 'none';
      return;
    }
    let stale = false;
    wettest = 'loading';
    data
      .loadDayMap(day)
      .then((m) => {
        if (stale) return;
        let best = -1, bestV = -1;
        for (const c of data.cellsOf(r)) {
          const v = m[c];
          if (v !== 65535 && v > bestV) { bestV = v; best = c; }
        }
        wettest = best < 0 ? null : { id: best, mm: bestV / 10 };
      })
      .catch(() => !stale && (wettest = null));
    return () => (stale = true);
  });
  const wettestName = $derived(
    typeof wettest === 'object' && wettest ? fmtLatLon(cellLat(data.grid, wettest.id), cellLon(data.grid, wettest.id)) : '—',
  );
  function openCell(id: number) {
    app.setPlace({ lat: cellLat(data.grid, id), lon: cellLon(data.grid, id), name: null });
  }
</script>

<section class="overview">
  <div class="left">
    <div class="hero" data-tour="day">
      <span class="chip glass">Rainfall · {formatDate(app.day)}</span>
      <h1 aria-live="polite">
        <span class="l1">{headline[0]}</span>
        <span class="l2">{headline[1]}</span>
      </h1>
      <p class="desc">{description}</p>
    </div>
    <div data-tour="week"><WeekStrip {week} onpick={(d) => app.setDay(d)} onstep={(n) => app.step(n)} /></div>
  </div>

  <aside class="right" aria-label="Rainfall at this place and wider areas">
    <PlaceCard
      {name}
      icon={isRegion ? 'layers' : 'pin'}
      cell={cellText}
      mm={view?.mm ?? null}
      month={ymd.m}
      monthTotal={view?.month.total ?? null}
      pct={view?.month.pct ?? null}
      category={view?.month.category ?? null}
      rainyDays={view && view.month.present ? view.month.rainyDays : null}
      status={headline.join(' ')}
    />
    <div class="scales" data-tour="scales">
      {#snippet regionCard(scale: string, r: { info: RegionInfo; series: Series | null } | null, fallback: string)}
        {#if r}
          <ScaleCard
            {scale}
            name={r.info.ref.name}
            mm={mmOf(r.series)}
            note={r.info.ref.cells ? (related.status === 'loading' ? 'Loading…' : 'No data for this day') : 'No IMD grid data for this area'}
            onclick={() => open(r.info)}
            onhover={() => warm(r.info)}
          />
        {:else if regionsOn}
          <ScaleCard {scale} name="—" note={fallback} />
        {:else}
          <ScaleCard {scale} name="{scale} average" soon note="Coming soon" />
        {/if}
      {/snippet}
      {#snippet wettestCard(scale: string)}
        <ScaleCard
          {scale}
          name={wettest === 'loading' ? 'Finding…' : wettestName}
          mm={typeof wettest === 'object' && wettest ? wettest.mm : null}
          cond={typeof wettest === 'object' && wettest ? 'Wettest grid cell that day' : ''}
          note={wettest === 'loading' ? 'Loading the day map…' : wettest === 'none' ? 'No IMD grid cells here' : 'No data for this day'}
          onclick={typeof wettest === 'object' && wettest ? () => openCell((wettest as { id: number }).id) : undefined}
        />
      {/snippet}

      {#if isRegion && placeData.region?.kind === 'state'}
        <ScaleCard scale="All-India" name="India" mm={indiaMm} note={indiaNote} />
        {@render wettestCard('In this state')}
        <ScaleCard
          scale="Same day last year"
          name={lastYear ? formatDate(lastYear.day) : '—'}
          mm={lastYear?.mm ?? null}
          onclick={lastYear ? () => app.setDay(lastYear!.day) : undefined}
        />
      {:else if isRegion}
        {@render regionCard('State', related.state, 'State not found')}
        <ScaleCard scale="All-India" name="India" mm={indiaMm} note={indiaNote} />
        {@render wettestCard('In this district')}
      {:else}
        {@render regionCard('District', related.district, placeData.cellId != null ? 'No district data' : 'Pick a place in India')}
        {@render regionCard('State', related.state, placeData.cellId != null ? 'No state data' : 'Pick a place in India')}
        <ScaleCard scale="All-India" name="India" mm={indiaMm} note={indiaNote} />
      {/if}
    </div>
  </aside>
</section>

<style>
  .overview {
    height: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(300px, 29cqw, 400px);
    gap: clamp(20px, 3cqw, 44px);
  }
  .left {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-width: 0;
  }
  .hero {
    max-width: 720px;
  }
  .chip {
    color: #fff;
  }
  h1 {
    margin: clamp(10px, 2cqh, 22px) 0 clamp(10px, 1.8cqh, 18px);
    font-size: clamp(46px, 5.6cqw, 76px);
    font-weight: 500;
    line-height: 1.04;
    letter-spacing: -0.035em;
    display: flex;
    flex-direction: column;
  }
  .l2 {
    color: rgba(255, 255, 255, 0.96);
  }
  .desc {
    font-size: 16px;
    line-height: 1.6;
    color: var(--text-2);
    max-width: 560px;
    min-height: calc(3 * 1.6em);
  }
  .right {
    display: grid;
    grid-template-rows: auto 1fr;
    gap: 14px;
    min-height: 0;
  }
  .scales {
    display: grid;
    grid-template-rows: repeat(3, 1fr);
    gap: 12px;
    min-height: 0;
  }

  @media (max-width: 1199px), (max-height: 699px) {
    .overview {
      height: auto;
      grid-template-columns: 1fr;
      gap: 22px;
    }
    .left {
      gap: 18px;
    }
    .right {
      grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
      grid-template-rows: auto;
    }
    .scales {
      grid-template-rows: repeat(3, minmax(84px, 1fr));
    }
  }
  @media (max-width: 767px) {
    h1 {
      font-size: 44px;
    }
    .desc {
      font-size: 15px;
    }
    .right {
      grid-template-columns: 1fr;
    }
    .scales {
      grid-template-rows: none;
      grid-auto-rows: 86px;
    }
  }
</style>

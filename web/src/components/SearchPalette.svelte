<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import { CITIES, searchCities } from '../lib/cities';
  import * as data from '../lib/data';
  import { parseLatLon } from '../lib/grid';
  import { matchName, norm, pickKey, rankMatches, type Indexed } from '../lib/places';
  import { isPlaceholder, regionSubtitle, regionTitle, type RegionInfo } from '../lib/regions';
  import { app, placeLabel, regionPlace, type Place } from '../lib/state.svelte';
  import Icon from './Icon.svelte';
  import type { IconName } from '../lib/icons';

  interface Option {
    id: string;
    group: string;
    title: string;
    sub: string;
    place: Place;
    icon: IconName;
    prefetch: () => void;
  }

  let q = $state('');
  let active = $state(0);
  let input: HTMLInputElement;
  let list: HTMLUListElement | undefined = $state();
  const opener = document.activeElement as HTMLElement | null;
  const hasPlaces = data.meta?.has_places ?? false;

  // ---- sources: top.json (towns) on open; p/{key}.json (villages, localities) at >= 3 chars, debounced
  let top = $state.raw<Indexed[] | null>(null);
  let keys = $state.raw<Set<string> | null>(null);
  let shard = $state.raw<{ key: string; rows: Indexed[] } | null>(null);
  let shardBusy = $state(false);
  if (hasPlaces) {
    data.loadTopPlaces().then((t) => (top = t), () => {});
    data.loadPlaceKeys().then((k) => (keys = k), () => {});
  }

  const pick = $derived(hasPlaces && keys ? pickKey(q, keys) : null);
  $effect(() => {
    const p = pick;
    if (!p || !('key' in p)) return;
    if (shard?.key === p.key) return;
    shardBusy = true;
    let stale = false;
    const timer = setTimeout(() => {
      data.loadPlaceShard(p.key).then(
        (rows) => !stale && ((shard = { key: p.key, rows }), (shardBusy = false)),
        () => !stale && (shardBusy = false),
      );
    }, 140);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });

  const cellPrefetch = (lat: number, lon: number, cellId?: number) => () =>
    data.prefetchCell(cellId != null && cellId >= 0 ? cellId : data.locateCell(lat, lon));
  const regionOpt = (r: RegionInfo, i: number): Option => ({
    id: `g${r.kind[0]}${i}`,
    group: 'Places',
    title: regionTitle(r),
    sub: r.kind === 'district' ? `District · ${regionSubtitle(r)}${r.ref.cells ? '' : ' · no grid data'}` : `State${r.ref.cells ? '' : ' · no grid data'}`,
    place: regionPlace(r),
    icon: 'layers',
    prefetch: () => r.ref.cells && data.prefetchRegion({ kind: r.kind, code: r.ref.code }),
  });
  const placeOpt = (x: Indexed, group: string, score: number, i: number): Option => {
    const e = x.e;
    const alt = score === 1 || score === 4 ? (e[8] ?? []).find((a) => norm(a).startsWith(norm(q))) : undefined;
    return {
      id: `p${group[0]}${i}`,
      group,
      title: e[0],
      sub: data.placeSubtitle(e) + (alt ? ` · “${alt}”` : ''),
      place: { lat: e[1], lon: e[2], name: e[0], district: data.districtCodeAt(e[5]) },
      icon: e[7] === 0 ? 'pin' : 'flag',
      prefetch: cellPrefetch(e[1], e[2], e[3]),
    };
  };

  function regionHits(query: string): { r: RegionInfo; score: number }[] {
    const idx = data.regionIndex;
    if (!idx || norm(query).length < 2) return [];
    const out: { r: RegionInfo; score: number }[] = [];
    idx.states.forEach((ref, i) => {
      const sc = matchName(ref.name, query);
      if (sc >= 0) out.push({ r: { kind: 'state', idx: i, ref, state: ref }, score: sc });
    });
    idx.districts.forEach((ref, i) => {
      if (isPlaceholder(ref)) return;
      const sc = matchName(ref.name, query);
      if (sc >= 0) out.push({ r: { kind: 'district', idx: i, ref, state: idx.states[ref.state] ?? null }, score: sc + 0.5 });
    });
    return out.sort((a, b) => a.score - b.score).slice(0, 6);
  }

  const options = $derived.by((): Option[] => {
    const out: Option[] = [];
    const ll = parseLatLon(q);
    if (ll) {
      const id = data.locateCell(ll.lat, ll.lon);
      out.push({
        id: 'coord',
        group: 'Coordinates',
        title: `${ll.lat.toFixed(4)}, ${ll.lon.toFixed(4)}`,
        sub: id == null ? 'Outside the IMD data area' : 'Go to this location',
        place: { lat: ll.lat, lon: ll.lon, name: null },
        icon: 'pin',
        prefetch: cellPrefetch(ll.lat, ll.lon),
      });
      return out;
    }
    const n = norm(q);
    const saved = app.saved.filter((s) => !n || norm(placeLabel(s)).includes(n));
    saved.slice(0, n ? 3 : 4).forEach((s, i) =>
      out.push({
        id: `s${i}`,
        group: 'Saved',
        title: placeLabel(s),
        sub: s.region ? 'Saved area' : 'Saved place',
        place: s,
        icon: 'flag',
        prefetch: s.region ? () => data.prefetchRegion(s.region!) : cellPrefetch(s.lat, s.lon),
      }),
    );

    if (!n) {
      // popular: the largest towns (or the interim list)
      if (top) top.slice(0, 6).forEach((x, i) => out.push({ ...placeOpt(x, 'Popular', 0, i), group: 'Popular' }));
      else
        CITIES.slice(0, 6).forEach((c, i) =>
          out.push({ id: `c${i}`, group: 'Popular', title: c.name, sub: c.state, place: { lat: c.lat, lon: c.lon, name: c.name }, icon: 'pin', prefetch: cellPrefetch(c.lat, c.lon) }),
        );
      return out;
    }

    // towns + districts/states, ranked together: match quality first, towns before areas on ties
    type Hit = { score: number; o: Option };
    const hits: Hit[] = [];
    if (hasPlaces && top) rankMatches(top, q, 8).forEach(({ x, score }, i) => hits.push({ score, o: placeOpt(x, 'Places', score, i) }));
    else if (!hasPlaces)
      searchCities(q, 8).forEach((c, i) =>
        hits.push({ score: 1, o: { id: `c${i}`, group: 'Places', title: c.name, sub: c.state, place: { lat: c.lat, lon: c.lon, name: c.name }, icon: 'pin', prefetch: cellPrefetch(c.lat, c.lon) } }),
      );
    regionHits(q).forEach(({ r, score }, i) => hits.push({ score: score + 0.25, o: regionOpt(r, i) }));
    hits.sort((a, b) => a.score - b.score);
    out.push(...hits.slice(0, 9).map((h) => h.o));

    // villages & localities from the shard
    if (shard && n.startsWith(shard.key)) {
      const seen = new Set(out.map((o) => `${o.title}|${o.place.lat}|${o.place.lon}`));
      const vill = rankMatches(shard.rows.filter((x) => x.e[7] !== 0), q, 12)
        .filter(({ x }) => !seen.has(`${x.e[0]}|${x.e[1]}|${x.e[2]}`))
        .slice(0, 6);
      vill.forEach(({ x, score }, i) => out.push(placeOpt(x, 'Villages & localities', score, i)));
    }
    return out;
  });

  const hint = $derived.by(() => {
    if (!hasPlaces || !norm(q) || parseLatLon(q)) return '';
    if (pick && 'needMore' in pick) return 'Keep typing to search villages and localities…';
    if (pick && 'key' in pick && shardBusy) return 'Searching villages…';
    return '';
  });

  $effect(() => {
    void q;
    active = 0;
  });

  // Prefetch the highlighted result's data file so selecting it feels instant.
  $effect(() => {
    options[active]?.prefetch();
  });

  function choose(o: Option | undefined) {
    if (!o) return;
    app.setPlace(o.place);
    if (app.view === 'calendar' || app.view === 'about') app.view = 'overview';
    close();
  }
  function close() {
    app.searchOpen = false;
    opener?.focus?.();
  }

  async function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = options.length;
      if (!n) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      await tick();
      list?.querySelector(`[aria-selected="true"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Home' && options.length && !q) {
      active = 0;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      e.preventDefault(); // focus stays in the dialog: input is its only tab stop
    }
  }

  onMount(() => input.focus());
</script>

<div class="backdrop" transition:fade={{ duration: 160 }} onpointerdown={(e) => e.target === e.currentTarget && close()} role="presentation">
  <div class="dialog glass" role="dialog" aria-modal="true" aria-label="Search places" transition:fly={{ y: -12, duration: 200 }}>
    <div class="field">
      <Icon name="search" size={20} />
      <input
        bind:this={input}
        bind:value={q}
        onkeydown={onKey}
        type="text"
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls="search-results"
        aria-activedescendant={options[active] ? `opt-${options[active].id}` : undefined}
        aria-autocomplete="list"
        autocomplete="off"
        spellcheck="false"
        placeholder="Search a city, or type “lat, lon” (e.g. 18.52, 73.86)"
        aria-label="Search places or coordinates"
      />
      <kbd>Esc</kbd>
    </div>
    {#if options.length}
      <ul id="search-results" role="listbox" bind:this={list} aria-label="Results">
        {#each options as o, i (o.id)}
          {#if i === 0 || options[i - 1].group !== o.group}
            <li class="group" role="presentation">{o.group}</li>
          {/if}
          <li
            id="opt-{o.id}"
            role="option"
            aria-selected={i === active}
            class:active={i === active}
            onpointermove={() => (active = i)}
            onclick={() => choose(o)}
            onkeydown={() => {}}
          >
            <span class="ic"><Icon name={o.icon} size={18} /></span>
            <span class="t">{o.title}</span>
            <span class="s">{o.sub}</span>
          </li>
        {/each}
      </ul>
    {:else if !hint}
      <p class="empty">No matches. Try a town, district or state, or coordinates like “26.9, 75.8”.</p>
    {/if}
    {#if hint}<p class="empty" aria-live="polite">{hint}</p>{/if}
    <p class="hint">
      <kbd>↑</kbd><kbd>↓</kbd> to move · <kbd>Enter</kbd> to open ·
      {hasPlaces ? 'towns, villages, districts and states' : `an interim list of ${CITIES.length} cities`}
    </p>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgba(6, 24, 30, 0.35);
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding: 12vh 16px 16px;
    text-shadow: var(--shadow-text);
  }
  .dialog {
    width: min(620px, 100%);
    border-radius: 24px;
    padding: 10px;
    background: rgba(255, 255, 255, 0.2);
    --glass-blur: 30px;
  }
  .field {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 14px;
    height: 54px;
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.14);
  }
  .field:focus-within {
    box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.85);
  }
  input {
    flex: 1;
    min-width: 0;
    background: none;
    border: 0;
    outline: none;
    font-size: 17px;
  }
  input::placeholder {
    color: rgba(255, 255, 255, 0.7);
  }
  kbd {
    font: inherit;
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.4);
    color: var(--text-2);
  }
  ul {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    max-height: min(52vh, 420px);
    overflow-y: auto;
  }
  .group {
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-4);
    padding: 10px 14px 4px;
  }
  [role='option'] {
    display: grid;
    grid-template-columns: 26px 1fr auto;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-radius: 14px;
    cursor: pointer;
  }
  [role='option'].active {
    background: rgba(255, 255, 255, 0.24);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.5);
  }
  .t {
    font-weight: 500;
  }
  .s {
    font-size: 13px;
    color: var(--text-3);
  }
  .empty,
  .hint {
    font-size: 13px;
    color: var(--text-3);
    padding: 12px 14px 4px;
  }
  .hint {
    border-top: 1px solid rgba(255, 255, 255, 0.15);
    margin-top: 8px;
    padding-top: 10px;
    display: flex;
    gap: 4px;
    align-items: center;
    flex-wrap: wrap;
  }
</style>

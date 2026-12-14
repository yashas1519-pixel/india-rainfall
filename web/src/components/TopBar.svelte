<script lang="ts">
  import { fly } from 'svelte/transition';
  import { formatDate } from '../lib/domain';
  import * as data from '../lib/data';
  import { app, placeData, placeLabel, type Place } from '../lib/state.svelte';
  import DatePicker from './DatePicker.svelte';
  import Icon from './Icon.svelte';

  let { ready }: { ready: boolean } = $props();

  let dateBtn: HTMLButtonElement | undefined = $state();
  let pop: HTMLDivElement | undefined = $state();

  const warm = (p: Place) => (p.region ? data.prefetchRegion(p.region) : data.prefetchCell(data.locateCell(p.lat, p.lon)));
  // warm the town index before the palette opens
  const warmSearch = () => {
    if (data.meta?.has_places) {
      data.loadTopPlaces().catch(() => {});
      data.loadPlaceKeys().catch(() => {});
    }
  };
  function pickSaved(p: Place) {
    app.setPlace(p);
    if (app.view !== 'overview' && app.view !== 'trends') app.view = 'overview';
  }
  function closeDate(focusBtn = true) {
    app.dateOpen = false;
    if (focusBtn) dateBtn?.focus();
  }
  function onDocPointer(e: PointerEvent) {
    if (!app.dateOpen) return;
    const t = e.target as Node;
    if (pop?.contains(t) || dateBtn?.contains(t)) return;
    closeDate(false);
  }
  $effect(() => {
    if (app.dateOpen && pop) (pop.querySelector('[tabindex="0"]') as HTMLElement | null)?.focus();
  });
</script>

<svelte:document onpointerdown={onDocPointer} />

<header class="top">
  <div class="title">
    <p class="app">India Rainfall <span class="muted">· IMD 1901–2025</span></p>
    <p class="where">
      {#if ready}
        <span class="place">{placeLabel(app.place)}</span>
        <span class="sep" aria-hidden="true">·</span>
        <span class="date tabular">{formatDate(app.day)}</span>
      {:else}
        <span class="placeholder">Loading…</span>
      {/if}
    </p>
  </div>

  <div class="actions">
    {#if app.saved.length}
      <ul class="saved" aria-label="Saved places">
        {#each app.saved as p (p.region ? `${p.region.kind}:${p.region.code}` : p.lat + ',' + p.lon)}
          <li class="saved-chip glass">
            <button
              class="go"
              onclick={() => pickSaved(p)}
              onpointerenter={() => warm(p)}
              onfocus={() => warm(p)}
            >
              {placeLabel(p)}
            </button>
            <button class="rm" aria-label="Remove {placeLabel(p)} from saved places" onclick={() => app.removeSaved(p)}>
              <Icon name="x" size={13} stroke={2} />
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <button
      class="glass glass-btn"
      data-tour="save"
      class:on={app.isSaved}
      aria-pressed={app.isSaved}
      aria-label={app.isSaved ? 'Saved — remove this place' : 'Save this place'}
      title={app.isSaved ? 'Saved' : 'Save place'}
      disabled={!ready || placeData.status === 'outside'}
      onclick={() => app.toggleSave()}
    >
      <Icon name={app.isSaved ? 'check' : 'plus'} size={20} />
    </button>
    <button class="glass glass-btn" data-tour="search" aria-label="Search places (Ctrl K)" title="Search  ⌘K" disabled={!ready} onclick={() => (app.searchOpen = true)} onpointerenter={warmSearch} onfocus={warmSearch}>
      <Icon name="search" size={20} />
    </button>
    <div class="date-wrap">
      <button
        bind:this={dateBtn}
        class="glass glass-btn"
        data-tour="date"
        aria-label="Choose date, currently {formatDate(app.day, 'long')}"
        aria-expanded={app.dateOpen}
        aria-haspopup="dialog"
        title="Choose date"
        disabled={!ready}
        onclick={() => (app.dateOpen = !app.dateOpen)}
      >
        <Icon name="calendar" size={20} />
      </button>
      {#if app.dateOpen}
        <div
          class="pop"
          bind:this={pop}
          role="dialog"
          aria-label="Choose a date"
          tabindex="-1"
          transition:fly={{ y: -8, duration: 180 }}
          onkeydown={(e) => e.key === 'Escape' && closeDate()}
        >
          <DatePicker
            value={app.day}
            series={placeData.series}
            onpick={(d) => {
              app.setDay(d);
              closeDate();
            }}
          />
        </div>
      {/if}
    </div>
    <button
      class="glass glass-btn"
      aria-label="Take the tour"
      title="Take the tour"
      disabled={!ready}
      onpointerenter={() => import('./Tour.svelte')}
      onclick={() => app.startTour()}
    >
      <Icon name="help" size={20} />
    </button>
  </div>
</header>

<style>
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 54px;
    margin-bottom: clamp(10px, 2.2cqh, 26px);
    position: relative;
    z-index: 5;
  }
  .title {
    min-width: 0;
  }
  .app {
    font-size: 14px;
    color: var(--text-2);
    font-weight: 400;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .muted {
    color: var(--text-4);
  }
  .where {
    font-size: 21px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-top: 2px;
    letter-spacing: -0.01em;
  }
  .sep {
    opacity: 0.6;
    margin: 0 4px;
  }
  .placeholder {
    opacity: 0.6;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 12px;
    flex: none;
  }
  .glass-btn {
    color: #fff;
  }
  .glass-btn.on {
    background: rgba(255, 255, 255, 0.85);
    color: #12363b;
  }
  .glass-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .saved {
    display: flex;
    gap: 8px;
    list-style: none;
    margin: 0 4px 0 0;
    padding: 0;
    max-width: 38vw;
    overflow: hidden;
  }
  .saved-chip {
    display: flex;
    align-items: center;
    height: 34px;
    border-radius: 999px;
    padding: 0 4px 0 0;
    font-size: 13px;
    font-weight: 500;
    flex: none;
  }
  .saved-chip .go {
    padding: 0 8px 0 14px;
    height: 100%;
    border-radius: 999px;
    white-space: nowrap;
  }
  .saved-chip .rm {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    opacity: 0.7;
  }
  .saved-chip .rm:hover {
    opacity: 1;
    background: rgba(255, 255, 255, 0.2);
  }
  .date-wrap {
    position: relative;
  }
  .pop {
    position: absolute;
    right: 0;
    top: calc(100% + 10px);
    z-index: 20;
    outline: none;
    --glass: rgba(255, 255, 255, 0.24);
    --glass-blur: 34px;
  }

  @media (max-width: 1199px) {
    .saved {
      max-width: 30vw;
    }
  }
  @media (max-width: 767px) {
    .top {
      flex-wrap: wrap;
      gap: 8px;
    }
    .actions {
      display: contents;
    }
    .title {
      flex: 1 1 0;
    }
    .saved {
      order: 10;
      flex: 1 0 100%;
      max-width: none;
      overflow-x: auto;
      margin: 0;
      scrollbar-width: none;
    }
    .app {
      font-size: 12px;
    }
    .where {
      font-size: 16px;
      letter-spacing: -0.02em;
    }
    .sep {
      margin: 0 2px;
    }
    .glass-btn {
      width: 38px;
      height: 38px;
    }
    .top {
      gap: 6px;
    }
    .pop {
      position: fixed;
      left: 50%;
      right: auto;
      top: 120px;
      translate: -50% 0;
    }
  }
</style>

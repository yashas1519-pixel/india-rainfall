<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { fade, fly } from 'svelte/transition';
  import type { Component } from 'svelte';
  import * as data from './lib/data';
  import { sceneOf, valueAt, type Scene as SceneName } from './lib/domain';
  import { app, india, placeData, related, type View } from './lib/state.svelte';
  import Scene from './components/Scene.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import TopBar from './components/TopBar.svelte';
  import SearchPalette from './components/SearchPalette.svelte';
  import Overview from './views/Overview.svelte';
  import { firstVisitAction, markTourDone, tourDone } from './lib/tour-start';
  import Icon from './components/Icon.svelte';

  let ready = $state(false);
  let fatal = $state('');

  // Secondary views are separate chunks, fetched on first use (and warmed when idle).
  const loaders: Record<Exclude<View, 'overview'>, () => Promise<{ default: Component }>> = {
    trends: () => import('./views/Trends.svelte'),
    map: () => import('./views/MapView.svelte'),
    calendar: () => import('./views/CalendarView.svelte'),
    about: () => import('./views/About.svelte'),
  };
  const loaded = new Map<View, Promise<{ default: Component }>>();
  const loadView = (v: Exclude<View, 'overview'>) => {
    if (!loaded.has(v)) loaded.set(v, loaders[v]());
    return loaded.get(v)!;
  };

  // null until the first real scene is known, so a cold load doesn't flash a placeholder sky
  const scene: SceneName | null = $derived(
    fatal || placeData.status === 'outside' || placeData.status === 'error'
      ? 'partly'
      : ready && placeData.series
        ? sceneOf(valueAt(placeData.series, app.day))
        : null,
  );

  // Guided tour: lazy chunk; first-visit decision uses the URL as opened (before we rewrite it)
  const initialSearch = location.search;
  let tourP: Promise<{ default: Component<{ onclose: (finished: boolean) => void }> }> | null = null;
  const loadTour = () => (tourP ??= import('./components/Tour.svelte'));
  function endTour() {
    app.tourOpen = false;
    markTourDone();
  }
  function dismissToast() {
    app.tourToast = false;
    markTourDone();
  }

  onMount(() => {
    const onPop = () => app.applyUrl();
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable;
      if (app.tourOpen) return; // the tour captures its own keys
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        app.searchOpen = true;
        return;
      }
      if (typing || app.searchOpen || app.dateOpen || e.altKey || e.metaKey || e.ctrlKey) return;
      if (app.view !== 'overview' || !ready) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // don't hijack arrows inside widgets that use them (date grids, sliders)
        if (t.closest('[data-own-arrows]')) return;
        e.preventDefault();
        app.step((e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 7 : 1));
      }
    };
    addEventListener('popstate', onPop);
    addEventListener('keydown', onKey);

    (async () => {
      try {
        await data.init();
      } catch (e) {
        fatal = 'The rainfall data could not be loaded. ' + (e instanceof Error ? e.message : '');
        return;
      }
      const hasDate = app.restore();
      if (!hasDate) {
        // First visit: the wettest day of the latest year at the place (Mumbai by default).
        await placeData.load(app.place);
        const s = placeData.series;
        app.setDay((s && data.wettestDay(s, data.latestYear())) ?? data.lastDataDay());
      }
      ready = true;
      const first = firstVisitAction(initialSearch, tourDone());
      if (first === 'tour') {
        loadTour();
        setTimeout(() => app.startTour(), 600); // let the first scene settle
      } else if (first === 'toast') setTimeout(() => (app.tourToast = true), 1200);
      const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 300));
      idle(() => {
        india.load();
        for (const v of Object.keys(loaders) as Exclude<View, 'overview'>[]) loadView(v);
      });
    })();

    return () => {
      removeEventListener('popstate', onPop);
      removeEventListener('keydown', onKey);
    };
  });

  $effect(() => {
    const p = app.place;
    if (ready) untrack(() => placeData.load(p));
  });
  $effect(() => {
    const id = placeData.cellId, r = placeData.region, dist = app.place.district ?? null;
    if (ready) untrack(() => related.load(id, r, dist));
  });
  $effect(() => {
    if (ready) app.syncUrl();
  });
</script>

<div class="stage">
  <div class="frame">
    <Scene {scene} mm={ready && placeData.series ? valueAt(placeData.series, app.day) : null} />
    <a class="skip glass" href="#main">Skip to content</a>
    <Sidebar />
    <div class="content">
      <TopBar {ready} />
      <main id="main" class="main" tabindex="-1">
        {#if fatal}
          <div class="fatal glass panel" role="alert">
            <h2>Data unavailable</h2>
            <p class="sub">{fatal}</p>
          </div>
        {:else if !ready}
          <div class="loading" aria-live="polite"><span class="sr-only">Loading rainfall data…</span></div>
        {:else}
          {#key app.view}
            <div class="view" in:fade={{ duration: 220 }}>
              {#if app.view === 'overview'}
                <Overview />
              {:else}
                {#await loadView(app.view) then m}
                  <m.default />
                {:catch}
                  <div class="glass panel" role="alert"><h2>Couldn't load this view</h2><p class="sub">Check your connection and try again.</p></div>
                {/await}
              {/if}
            </div>
          {/key}
        {/if}
      </main>
    </div>
  </div>
</div>

{#if app.tourOpen}
  {#await loadTour() then m}
    <m.default onclose={endTour} />
  {/await}
{/if}

{#if app.tourToast && !app.tourOpen}
  <div class="toast glass" role="status" transition:fly={{ y: 16, duration: 260 }}>
    <span>New here? Take the 1-minute tour</span>
    <button class="go" onclick={() => app.startTour()}>Start tour</button>
    <button class="x" aria-label="Dismiss" onclick={dismissToast}><Icon name="x" size={16} stroke={2} /></button>
  </div>
{/if}

{#if app.searchOpen}
  <SearchPalette />
{/if}

<style>
  .stage {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background:
      radial-gradient(ellipse at 30% 20%, rgba(255, 255, 255, 0.14), transparent 60%),
      radial-gradient(ellipse at 80% 90%, rgba(0, 0, 0, 0.18), transparent 60%),
      var(--margin-bg);
    transition: background-color 0.7s;
  }
  .frame {
    position: relative;
    overflow: hidden;
    width: 100vw;
    height: 100dvh;
    container-type: size;
    text-shadow: var(--shadow-text);
    isolation: isolate;
  }
  .content {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    z-index: 2;
  }
  .main {
    flex: 1;
    min-height: 0;
    position: relative;
    outline: none;
  }
  .view {
    height: 100%;
  }
  .loading {
    height: 100%;
  }
  .fatal {
    max-width: 520px;
    margin: 40px auto;
  }
  .toast {
    position: fixed;
    z-index: 60;
    left: 50%;
    bottom: 28px;
    translate: -50% 0;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 8px 8px 18px;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 500;
    white-space: nowrap;
    background: rgba(255, 255, 255, 0.22);
    text-shadow: var(--shadow-text);
  }
  .toast .go {
    height: 34px;
    padding: 0 16px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.92);
    color: #10343a;
    font-weight: 700;
    text-shadow: none;
  }
  .toast .x {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    display: grid;
    place-items: center;
  }
  .toast .x:hover {
    background: rgba(255, 255, 255, 0.2);
  }
  @media (max-width: 767px) {
    .toast {
      bottom: 92px; /* above the bottom bar */
      font-size: 13px;
    }
  }
  .skip {
    position: absolute;
    left: 16px;
    top: 16px;
    z-index: 10;
    padding: 10px 16px;
    border-radius: 999px;
    color: #fff;
    transform: translateY(-200%);
  }
  .skip:focus {
    transform: none;
  }

  /* Desktop: the 16:10 framed dashboard from the reference */
  @media (min-width: 1200px) and (min-height: 700px) {
    .frame {
      width: min(calc(100vw - 56px), calc((100dvh - 56px) * 1.6));
      height: auto;
      aspect-ratio: 16 / 10;
      border-radius: var(--r-frame);
      box-shadow:
        0 30px 80px rgba(0, 20, 28, 0.35),
        0 0 0 1px rgba(255, 255, 255, 0.12);
    }
    .content {
      left: 124px;
      padding: 26px 30px 26px 8px;
    }
  }
  /* Tablet */
  @media (min-width: 768px) and (not ((min-width: 1200px) and (min-height: 700px))) {
    .content {
      left: 104px;
      padding: 18px 20px 0 4px;
    }
    .main {
      overflow-y: auto;
      padding-bottom: 20px;
    }
  }
  /* Phone: sidebar becomes a bottom bar */
  @media (max-width: 767px) {
    .content {
      padding: 14px 14px 0;
      bottom: 76px;
    }
    .main {
      overflow-y: auto;
      padding-bottom: 16px;
      scrollbar-width: thin;
      scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
    }
  }
</style>

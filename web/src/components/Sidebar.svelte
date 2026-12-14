<script lang="ts">
  import { app, type View } from '../lib/state.svelte';
  import Icon from './Icon.svelte';
  import type { IconName } from '../lib/icons';

  const items: { view: View; label: string; icon: IconName }[] = [
    { view: 'overview', label: 'Overview', icon: 'dashboard' },
    { view: 'trends', label: 'Trends', icon: 'chart' },
    { view: 'map', label: 'Map', icon: 'globe' },
    { view: 'calendar', label: 'Calendar', icon: 'calendar' },
    { view: 'about', label: 'About', icon: 'info' },
  ];
  const active = $derived(Math.max(0, items.findIndex((i) => i.view === app.view)));
</script>

<nav class="sidebar glass" data-tour="nav" aria-label="Views" style:--i={active}>
  <div class="logo" aria-hidden="true">
    <svg viewBox="0 0 40 40" width="40" height="40">
      <circle cx="20" cy="20" r="18.5" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.7)" stroke-width="1.2" />
      <g fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round">
        <path d="M10 15.5c2.5-2.2 5-2.2 7.5 0s5 2.2 7.5 0 5-2.2 5 0" />
        <path d="M10 20.5c2.5-2.2 5-2.2 7.5 0s5 2.2 7.5 0 5-2.2 5 0" opacity=".8" />
        <path d="M10 25.5c2.5-2.2 5-2.2 7.5 0s5 2.2 7.5 0 5-2.2 5 0" opacity=".6" />
      </g>
    </svg>
  </div>
  <div class="navwrap">
  <span class="indicator" aria-hidden="true"></span>
  <ul>
    {#each items as it}
      <li>
        <button
          class="nav-btn"
          class:active={app.view === it.view}
          aria-current={app.view === it.view ? 'page' : undefined}
          aria-label={it.label}
          title={it.label}
          onclick={() => (app.view = it.view)}
        >
          <Icon name={it.icon} size={22} stroke={1.5} />
          <span class="lbl">{it.label}</span>
        </button>
      </li>
    {/each}
  </ul>
  </div>
  <div class="spacer"></div>
</nav>

<style>
  .sidebar {
    position: absolute;
    z-index: 3;
    left: 22px;
    top: 22px;
    bottom: 22px;
    width: 80px;
    border-radius: 40px;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 18px 0;
    --step: 62px;
  }
  .logo {
    margin-bottom: 34px;
    filter: drop-shadow(0 2px 6px rgba(0, 20, 30, 0.3));
  }
  .navwrap {
    position: relative;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .nav-btn {
    width: 48px;
    height: 48px;
    border-radius: 16px;
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.72);
    transition:
      color 0.2s,
      background-color 0.2s;
    filter: drop-shadow(0 1px 2px rgba(0, 20, 30, 0.35));
  }
  .nav-btn:hover {
    color: #fff;
    background: rgba(255, 255, 255, 0.12);
  }
  .nav-btn.active {
    color: #fff;
    background: rgba(255, 255, 255, 0.2);
  }
  .lbl {
    display: none;
  }
  /* Short white bar on the sidebar's left edge, sliding to the active item (transform only). */
  .indicator {
    position: absolute;
    left: -16px;
    top: 12px;
    width: 3px;
    height: 24px;
    border-radius: 0 3px 3px 0;
    background: #fff;
    box-shadow: 0 0 10px rgba(255, 255, 255, 0.8);
    transform: translateY(calc(var(--i) * var(--step)));
    transition: transform 0.35s var(--ease);
  }
  .spacer {
    flex: 1;
  }

  @media (max-width: 1199px), (max-height: 699px) {
    .sidebar {
      left: 14px;
      top: 14px;
      bottom: 14px;
      width: 76px;
    }
  }

  @media (max-width: 767px) {
    .sidebar {
      left: 10px;
      right: 10px;
      top: auto;
      bottom: 10px;
      width: auto;
      height: 62px;
      border-radius: 31px;
      flex-direction: row;
      padding: 0 8px;
    }
    .logo,
    .spacer,
    .indicator {
      display: none;
    }
    .navwrap {
      width: 100%;
    }
    ul {
      flex-direction: row;
      justify-content: space-around;
      width: 100%;
      gap: 0;
    }
    li {
      flex: 1;
      display: grid;
      place-items: center;
    }
    .nav-btn {
      width: 100%;
      max-width: 72px;
      height: 52px;
      gap: 2px;
      grid-template-rows: auto auto;
      border-radius: 16px;
    }
    .lbl {
      display: block;
      font-size: 10.5px;
      font-weight: 500;
    }
  }
</style>

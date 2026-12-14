<script lang="ts">
  import { INTENSITY_LABEL, fmtMm, intensityOf } from '../lib/domain';
  import WeatherIcon from './WeatherIcon.svelte';

  let {
    scale,
    name,
    mm = null,
    note = '',
    soon = false,
    cond = '',
    onclick,
    onhover,
  }: {
    scale: string;
    name: string;
    mm?: number | null;
    note?: string;
    soon?: boolean;
    cond?: string;
    onclick?: () => void;
    onhover?: () => void;
  } = $props();

  const condition = $derived(
    soon ? note : mm == null ? note || 'No data for this day' : cond || INTENSITY_LABEL[intensityOf(mm)],
  );
  const label = $derived(`${scale}: ${name}, ${condition}${mm != null && !soon ? `, ${fmtMm(mm)} mm` : ''}`);
</script>

<svelte:element
  this={onclick ? 'button' : 'article'}
  class="card glass"
  class:soon
  class:link={!!onclick}
  aria-label={onclick ? `${label}. Open` : label}
  {onclick}
  onpointerenter={onhover}
  onfocus={onhover}
  role={onclick ? undefined : 'group'}
>
  <div class="text">
    <p class="scale">{scale}</p>
    <h3>{name}</h3>
    <p class="cond">{condition}</p>
  </div>
  <div class="val">
    {#if soon}
      <span class="badge">Soon</span>
    {:else}
      <WeatherIcon {mm} size={20} />
      <span class="num tabular">{mm == null ? '—' : fmtMm(mm)}</span><span class="u">mm</span>
    {/if}
  </div>
</svelte:element>

<style>
  .card {
    border-radius: 22px;
    padding: 0 22px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 0;
  }
  .text {
    min-width: 0;
    text-align: left;
  }
  .link {
    width: 100%;
    color: inherit;
    text-shadow: inherit;
    transition:
      background-color 0.2s,
      transform 0.2s var(--ease);
  }
  .link:hover {
    background-color: var(--glass-hover);
  }
  .link:active {
    transform: scale(0.985);
  }
  .scale {
    font-size: 12px;
    color: var(--text-4);
  }
  h3 {
    font-size: 17px;
    font-weight: 700;
    margin: 2px 0 1px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .cond {
    font-size: 13px;
    color: var(--text-3);
  }
  .val {
    display: flex;
    align-items: baseline;
    gap: 3px;
    flex: none;
  }
  .val :global(svg) {
    align-self: center;
    margin-right: 6px;
    opacity: 0.9;
  }
  .num {
    font-size: clamp(28px, 2.9cqw, 38px);
    font-weight: 500;
    letter-spacing: -0.03em;
  }
  .u {
    font-size: 13px;
    opacity: 0.8;
  }
  .soon h3 {
    font-weight: 500;
    opacity: 0.85;
  }
  .badge {
    font-size: 12px;
    font-weight: 500;
    padding: 5px 11px;
    border-radius: 999px;
    border: 1px dashed rgba(255, 255, 255, 0.5);
    color: var(--text-2);
  }
</style>

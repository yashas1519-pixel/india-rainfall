<script lang="ts">
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import { DEPARTURE_LABEL, MONTHS_SHORT, fmtMm, fmtPct, type Departure } from '../lib/domain';
  import Icon from './Icon.svelte';

  let {
    name,
    cell,
    mm,
    month,
    monthTotal,
    pct,
    category,
    rainyDays,
    status,
    icon = 'pin',
  }: {
    name: string;
    cell: string;
    mm: number | null;
    month: number;
    monthTotal: number | null;
    pct: number | null;
    category: Departure | null;
    rainyDays: number | null;
    status: string;
    icon?: 'pin' | 'layers';
  } = $props();

  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const big = new Tween(0, { duration: reduced ? 0 : 650, easing: cubicOut });
  $effect(() => {
    big.target = mm ?? 0;
  });
  const bigText = $derived(mm == null ? '—' : big.current >= 100 ? Math.round(big.current).toString() : big.current.toFixed(1));
</script>

<article class="card glass" data-tour="place" aria-labelledby="place-name">
  <header>
    <span class="pin"><Icon name={icon} size={18} /></span>
    <div class="names">
      <h2 id="place-name">{name}</h2>
      <p class="cell">{cell}</p>
    </div>
  </header>

  <p class="big" aria-live="polite">
    <span class="tabular">{bigText}</span><span class="u">mm</span>
    <span class="sr-only">{mm == null ? status || 'no data' : `${fmtMm(mm)} millimetres`}</span>
  </p>

  <dl class="metrics">
    <div class="m">
      <dt><Icon name="droplets" size={16} /> {MONTHS_SHORT[month - 1]} total</dt>
      <dd class="tabular">{monthTotal == null ? '—' : `${fmtMm(monthTotal, 0)} mm`}</dd>
    </div>
    <div class="m">
      <dt><Icon name="percent" size={16} /> {category ? DEPARTURE_LABEL[category] : 'of normal'}</dt>
      <dd class="tabular" title={pct == null ? 'Normal (1971–2020) not available in this build yet' : undefined}>{fmtPct(pct)}</dd>
    </div>
    <div class="m">
      <dt><Icon name="umbrella" size={16} /> Rainy days</dt>
      <dd class="tabular">{rainyDays ?? '—'}</dd>
    </div>
  </dl>
</article>

<style>
  .card {
    border-radius: var(--r-card);
    padding: clamp(16px, 2.4cqh, 24px) 24px clamp(14px, 2.2cqh, 22px);
    display: flex;
    flex-direction: column;
  }
  header {
    display: flex;
    gap: 10px;
    align-items: flex-start;
  }
  .pin {
    margin-top: 2px;
    opacity: 0.95;
  }
  h2 {
    font-size: 18px;
    font-weight: 500;
    line-height: 1.3;
  }
  .cell {
    font-size: 12px;
    color: var(--text-4);
    margin-top: 1px;
  }
  .big {
    margin: clamp(2px, 1cqh, 10px) 0 clamp(6px, 1.4cqh, 14px);
    line-height: 1;
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .big .tabular {
    font-size: clamp(64px, 7.6cqw, 96px);
    font-weight: 500;
    letter-spacing: -0.045em;
  }
  .u {
    font-size: 22px;
    font-weight: 500;
    opacity: 0.85;
  }
  .metrics {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin: 0;
    padding-top: clamp(10px, 1.6cqh, 16px);
    border-top: 1px solid rgba(255, 255, 255, 0.2);
  }
  .m {
    min-width: 0;
  }
  dt {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--text-3);
    white-space: nowrap;
  }
  dd {
    margin: 4px 0 0;
    font-size: 17px;
    font-weight: 700;
    white-space: nowrap;
  }
</style>

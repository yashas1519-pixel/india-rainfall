<script lang="ts">
  // Guided tour ("coach marks"). Lazy-loaded: App imports this chunk only when the tour starts.
  import { onMount, tick } from 'svelte';
  import { fade } from 'svelte/transition';
  import { STEPS, placeCard, type Rect } from '../lib/tour';

  let { onclose }: { onclose: (finished: boolean) => void } = $props();

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const PAD = 8;

  let i = $state(0);
  const step = $derived(STEPS[i]);
  const last = $derived(i === STEPS.length - 1);

  let vp = $state({ w: innerWidth, h: innerHeight });
  let target = $state<Rect | null>(null);
  let radius = $state(20);
  let cardEl: HTMLDivElement | undefined = $state();
  let cardH = $state(0);
  const cardW = $derived(Math.min(360, vp.w - 24));
  const pos = $derived(placeCard(target, { w: cardW, h: cardH || 240 }, vp));

  const opener = document.activeElement as HTMLElement | null;

  function findTarget(): HTMLElement | null {
    if (!step.target) return null;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const visible = r.width > 0 && r.height > 0 && (el.checkVisibility?.({ checkVisibilityCSS: true }) ?? true);
    return visible ? el : null;
  }

  function measure() {
    vp = { w: innerWidth, h: innerHeight };
    const el = findTarget();
    if (!el) {
      target = null;
      return;
    }
    const r = el.getBoundingClientRect();
    // clip to the viewport so a partly scrolled target still gets a sensible spotlight
    const x0 = Math.max(4, r.left - PAD), y0 = Math.max(4, r.top - PAD);
    const x1 = Math.min(vp.w - 4, r.right + PAD), y1 = Math.min(vp.h - 4, r.bottom + PAD);
    target = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
    const br = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    radius = Math.min(Math.max(br + PAD / 2, 14), Math.min(target.w, target.h) / 2);
  }

  /** Bring the target on screen (phones: .main scrolls), then keep measuring while things settle. */
  let settle = 0;
  async function show() {
    await tick();
    const el = findTarget();
    if (el) {
      const r = el.getBoundingClientRect();
      const room = innerHeight - (cardH || 240) - 60;
      const off = r.top < 64 || r.bottom > innerHeight - 84;
      if (off || r.height > room) {
        el.scrollIntoView({ block: r.height > room ? 'start' : 'center', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
      }
    }
    measure();
    cancelAnimationFrame(settle);
    const t0 = performance.now();
    const loop = () => {
      measure();
      if (performance.now() - t0 < 600) settle = requestAnimationFrame(loop);
    };
    settle = requestAnimationFrame(loop);
    cardEl?.focus({ preventScroll: true });
  }

  function go(n: number) {
    const j = i + n;
    if (j < 0) return;
    if (j >= STEPS.length) return close(true);
    i = j;
    show();
  }
  function close(finished: boolean) {
    cancelAnimationFrame(settle);
    onclose(finished);
  }

  function onKey(e: KeyboardEvent) {
    const inCardButton = e.target instanceof HTMLButtonElement && cardEl?.contains(e.target);
    if (e.key === 'Escape') close(false);
    else if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Enter' && !inCardButton) go(1);
    else if (e.key === 'Tab') {
      // keep focus inside the card
      const f = [...(cardEl?.querySelectorAll<HTMLElement>('button') ?? [])];
      if (!f.length) return;
      const a = f.indexOf(document.activeElement as HTMLElement);
      const n = e.shiftKey ? (a <= 0 ? f.length - 1 : a - 1) : a === f.length - 1 ? 0 : a + 1;
      f[n].focus();
    } else if (e.key === 'Enter' || e.key === ' ') return; // let the focused card button act
    else return;
    // captured: the week strip, map and app shortcuts never see these keys while the tour is open
    e.preventDefault();
    e.stopPropagation();
  }

  onMount(() => {
    const onResize = () => measure();
    addEventListener('keydown', onKey, true);
    addEventListener('resize', onResize);
    addEventListener('orientationchange', onResize);
    addEventListener('scroll', onResize, true); // the phone .main scrolls
    show();
    return () => {
      removeEventListener('keydown', onKey, true);
      removeEventListener('resize', onResize);
      removeEventListener('orientationchange', onResize);
      removeEventListener('scroll', onResize, true);
      cancelAnimationFrame(settle);
      opener?.focus?.({ preventScroll: true });
    };
  });

  // A centred step collapses the spotlight to a point in the middle: the whole page dims.
  const spot = $derived(target ?? { x: vp.w / 2, y: vp.h / 2, w: 0, h: 0 });
</script>

<div class="tour" class:still={reduced} transition:fade={{ duration: reduced ? 120 : 220 }}>
  <!-- blocks clicks on the page while the tour runs; the page stays live underneath -->
  <div class="catch" aria-hidden="true"></div>
  <div
    class="spot"
    class:none={!target}
    aria-hidden="true"
    style:transform="translate({spot.x}px, {spot.y}px)"
    style:width="{spot.w}px"
    style:height="{spot.h}px"
    style:border-radius="{target ? radius : 0}px"
  ></div>

  <div
    class="card glass"
    bind:this={cardEl}
    bind:offsetHeight={cardH}
    role="dialog"
    aria-modal="true"
    aria-labelledby="tour-title"
    aria-describedby="tour-text"
    tabindex="-1"
    style:width="{cardW}px"
    style:transform="translate({pos.x}px, {pos.y}px)"
  >
    {#key i}
      <div class="body" in:fade={{ duration: reduced ? 120 : 260 }}>
        <p class="count tabular">{i + 1} / {STEPS.length}</p>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-text" aria-live="polite">{step.text}</p>
      </div>
    {/key}
    <div class="dots" aria-hidden="true">
      {#each STEPS as _, k}<span class:on={k === i} class:past={k < i}></span>{/each}
    </div>
    <div class="buttons">
      <button class="skip" onclick={() => close(false)}>Skip tour</button>
      <span class="grow"></span>
      {#if i > 0}<button class="ghost" onclick={() => go(-1)}>Back</button>{/if}
      <button class="primary" onclick={() => go(1)}>{last ? 'Done' : 'Next'}</button>
    </div>
  </div>
</div>

<style>
  .tour {
    position: fixed;
    inset: 0;
    z-index: 80;
    text-shadow: var(--shadow-text);
  }
  .catch {
    position: absolute;
    inset: 0;
  }
  /* The spotlight: a rounded hole whose huge shadow dims everything else to ~55%. */
  .spot {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
    box-shadow:
      0 0 0 200vmax rgba(4, 18, 24, 0.55),
      0 0 0 2px rgba(255, 255, 255, 0.7),
      0 0 28px 6px rgba(255, 255, 255, 0.32);
    transition:
      transform 0.35s var(--ease),
      width 0.35s var(--ease),
      height 0.35s var(--ease),
      border-radius 0.35s var(--ease);
  }
  .spot.none {
    box-shadow: 0 0 0 200vmax rgba(4, 18, 24, 0.55);
  }
  .card {
    position: absolute;
    left: 0;
    top: 0;
    border-radius: 22px;
    padding: 18px 20px 16px;
    background: rgba(255, 255, 255, 0.2);
    --glass-blur: 30px;
    outline: none;
    transition: transform 0.35s var(--ease);
  }
  .still .spot,
  .still .card {
    transition: none;
  }
  .count {
    font-size: 12px;
    color: var(--text-3);
  }
  h2 {
    font-size: 20px;
    font-weight: 700;
    margin: 4px 0 6px;
    letter-spacing: -0.01em;
  }
  #tour-text {
    font-size: 14.5px;
    line-height: 1.55;
    color: var(--text-2);
  }
  .dots {
    display: flex;
    gap: 6px;
    margin: 14px 0 12px;
  }
  .dots span {
    width: 6px;
    height: 6px;
    border-radius: 3px;
    background: rgba(255, 255, 255, 0.3);
    transition:
      background-color 0.25s,
      transform 0.25s;
  }
  .dots .past {
    background: rgba(255, 255, 255, 0.6);
  }
  .dots .on {
    background: #fff;
    transform: scale(1.35);
  }
  .buttons {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .grow {
    flex: 1;
  }
  .buttons button {
    height: 36px;
    padding: 0 16px;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 500;
  }
  .skip {
    padding: 0 6px !important;
    color: var(--text-3);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .ghost {
    background: rgba(255, 255, 255, 0.14);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
  }
  .primary {
    background: rgba(255, 255, 255, 0.92);
    color: #10343a;
    text-shadow: none;
    font-weight: 700 !important;
  }
  .ghost:hover {
    background: rgba(255, 255, 255, 0.24);
  }
  .primary:hover {
    background: #fff;
  }
</style>

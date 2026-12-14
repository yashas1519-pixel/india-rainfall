<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import type { Scene } from '../lib/domain';
  import { Effects } from '../lib/effects';
  import { SCENES } from '../lib/scenes';

  let { scene, mm = null }: { scene: Scene | null; mm?: number | null } = $props();

  let canvas: HTMLCanvasElement;
  let fx: Effects | null = null;
  let reduced = $state(false);
  let gen = $state(0);
  let lastScene: Scene | null = null;

  const def = $derived(SCENES[scene ?? 'partly']);
  // rain density follows the day's mm continuously (2.5 mm ≈ 0.3 … ≥ 200 mm = 1)
  const fxp = $derived(
    def.fx.rain > 0 && mm != null ? { ...def.fx, rain: Math.min(1, 0.2 + 0.8 * Math.sqrt(mm / 200)), speed: def.fx.speed * (0.9 + 0.2 * Math.min(1, mm / 150)) } : def.fx,
  );

  // Each scene change stacks the new layer on top and fades it in; the old one leaves after.
  $effect.pre(() => {
    if (scene !== lastScene) {
      lastScene = scene;
      untrack(() => gen++);
    }
  });

  $effect(() => {
    if (scene) fx?.set(fxp);
    const root = document.documentElement.style;
    root.setProperty('--margin-bg', def.margin);
    root.setProperty('--glass-dim', String(def.dim));
  });

  onMount(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    reduced = mq.matches;
    fx = new Effects(canvas, scene ? fxp : { clouds: 0, dark: 0, sun: 0, rain: 0, speed: 1, lightning: 0 }, reduced);
    const onChange = () => {
      reduced = mq.matches;
      fx?.setReduced(reduced);
    };
    mq.addEventListener('change', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
      fx?.destroy();
    };
  });
</script>

<div class="scene" aria-hidden="true">
  {#key scene}
    {#if scene}
    <div
      class="layer"
      style:z-index={gen}
      style:--sky0={def.sky[0]}
      style:--sky1={def.sky[1]}
      style:--sky2={def.sky[2]}
      style:--glow={def.glow}
      style:--sun={def.sunGlow}
      style:--f0={def.fields[0]}
      style:--f1={def.fields[1]}
      style:--f2={def.fields[2]}
      style:--scrim={def.scrim}
      in:fade={{ duration: reduced ? 0 : 700 }}
      out:fade={{ delay: reduced ? 0 : 700, duration: 1 }}
    >
      {#if def.photo}
        <div class="photo" style:background-image="url({def.photo})"></div>
      {:else}
        <div class="sky"></div>
        <div class="fields"></div>
        <div class="treeline"></div>
        <div class="haze"></div>
      {/if}
      <div class="scrim"></div>
    </div>
    {/if}
  {/key}
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .scene {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: #1d3a40;
    contain: strict;
  }
  .layer {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }
  .photo {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center;
  }
  .sky {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(ellipse 30% 28% at 60% 13%, var(--sun), transparent 70%),
      radial-gradient(ellipse 90% 22% at 55% 62%, var(--glow), transparent 75%),
      linear-gradient(180deg, var(--sky0) 0%, var(--sky1) 38%, var(--sky2) 61%, var(--sky2) 64%);
  }
  /* Crop rows: stripes laid flat and tilted back in perspective so they converge on the horizon. */
  .fields {
    position: absolute;
    left: -60%;
    right: -60%;
    top: 62%;
    height: 90%;
    transform-origin: 50% 0;
    transform: perspective(420px) rotateX(62deg);
    background:
      repeating-linear-gradient(90deg, rgba(10, 30, 8, 0.28) 0 3px, transparent 3px 22px, rgba(255, 255, 210, 0.05) 22px 25px, transparent 25px 34px),
      repeating-linear-gradient(180deg, transparent 0 120px, rgba(0, 0, 0, 0.12) 120px 124px),
      linear-gradient(180deg, var(--f0) 0%, var(--f1) 30%, var(--f2) 75%);
  }
  .treeline {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(62% - 9px);
    height: 12px;
    background:
      radial-gradient(ellipse 4% 100% at 12% 100%, rgba(20, 40, 22, 0.8), transparent 70%),
      radial-gradient(ellipse 6% 100% at 34% 100%, rgba(20, 40, 22, 0.7), transparent 70%),
      radial-gradient(ellipse 3% 100% at 61% 100%, rgba(20, 40, 22, 0.8), transparent 70%),
      radial-gradient(ellipse 5% 100% at 83% 100%, rgba(20, 40, 22, 0.7), transparent 70%),
      linear-gradient(180deg, transparent 50%, rgba(24, 44, 24, 0.55));
    filter: blur(1.5px);
  }
  .haze {
    position: absolute;
    left: 0;
    right: 0;
    top: 52%;
    height: 22%;
    background: linear-gradient(180deg, transparent, var(--glow) 45%, transparent);
    opacity: 0.45;
  }
  /* Keeps white text readable on bright scenes: darker behind the headline, the cards and the week strip. */
  .scrim {
    position: absolute;
    inset: 0;
    opacity: var(--scrim);
    background:
      radial-gradient(ellipse 55% 55% at 22% 30%, rgba(0, 22, 30, 0.85), transparent 70%),
      radial-gradient(ellipse 40% 70% at 88% 55%, rgba(0, 22, 30, 0.5), transparent 70%),
      linear-gradient(0deg, rgba(0, 22, 30, 0.8), transparent 35%);
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 100000;
    pointer-events: none;
  }
</style>

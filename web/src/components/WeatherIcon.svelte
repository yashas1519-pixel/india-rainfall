<script lang="ts">
  import { intensityOf } from '../lib/domain';
  import { WX } from '../lib/icons';

  let { mm, size = 22, filled = false }: { mm: number | null; size?: number; filled?: boolean } = $props();
  const icon = $derived(WX[mm == null ? 'nodata' : intensityOf(mm)]);
</script>

<svg
  class="wx"
  class:filled
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.6"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"
>
  {#each icon.body as d}<path class="body" {d} />{/each}
  {#each icon.lines as d}<path {d} />{/each}
</svg>

<style>
  .wx {
    flex: none;
    overflow: visible;
  }
  .body {
    fill: transparent;
    transition: fill 0.3s;
  }
  .filled .body {
    fill: currentColor;
  }
</style>

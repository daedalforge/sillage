<script lang="ts">
  import { onMount } from "svelte";
  import { drawLineChart, type LineChartSpec } from "../charts";

  let {
    spec,
    label,
    className = "",
  }: {
    spec: LineChartSpec;
    label: string;
    className?: string;
  } = $props();

  let container: HTMLDivElement;

  function draw(): void {
    if (container) drawLineChart(container, spec);
  }

  $effect(() => {
    spec;
    if (!container) return;
    window.requestAnimationFrame(draw);
  });

  onMount(() => {
    if (!container) return;
    draw();
    const observer = new ResizeObserver(() => {
      draw();
    });
    observer.observe(container);
    return () => observer.disconnect();
  });
</script>

<div class={`chart-wrap ${className}`} bind:this={container} role="img" aria-label={label}></div>

<script>
  // The club's incidents per corner, race by race: one line over the last
  // few races, widened on request to every race on file. A hairline follows
  // the pointer (or the arrow keys) and the readout sits above the nearest
  // point.
  import { fmtDate } from './format.js';

  // points: [{ id, title, date, value, own?, round?, tick? }], oldest first;
  // `own`, when given, is the race's figure on its own, named in the readout.
  // `allLabel` names the range that shows every point; `label` says whose
  // rate it is, for the chart's accessible name, and `ownLabel` names the
  // single session's own figure in the readout.
  // `height` is the drawing's height in CSS pixels at the box's width.
  let { points = [], initial = 8, allLabel = 'All', label = 'Club incidents per corner', ownLabel = 'This race', height = 220 } = $props();

  // How many sessions to show: the stake rule's window (WINDOW_RACES in
  // stake-rules.js), when the club has run more than that, then the lot.
  const PRESETS = [8];
  const options = $derived([
    ...PRESETS.filter((n) => n < points.length).map((n) => ({ n, label: `Last ${n}` })),
    { n: points.length, label: allLabel },
  ]);
  // svelte-ignore state_referenced_locally
  let want = $state(initial);
  const n = $derived(options.some((o) => o.n === want) ? want : points.length);
  const shown = $derived(points.slice(-n));
  // A long run packs too many sessions to label along the baseline; the
  // readout still names each one under the pointer.
  const dense = $derived(shown.length > 12);

  // ---- Layout: the width follows the box (a guess until it is measured,
  // so the server renders a chart too); the height is fixed. ----
  let measured = $state(0);
  const width = $derived(measured || 640);
  const H = height, ML = 46, MR = 18, MT = 18, MB = 30;
  const innerW = $derived(Math.max(0, width - ML - MR));
  const innerH = H - MT - MB;
  const x = (i) => (shown.length > 1 ? ML + (i * innerW) / (shown.length - 1) : ML + innerW / 2);
  // The scale runs from zero to a round figure just above the highest rate,
  // in round steps (0.005, 0.01, 0.02 …), at most five of them.
  const scale = $derived.by(() => {
    const top = Math.max(0, ...shown.map((p) => p.value ?? 0));
    if (top === 0) return { step: 0.005, max: 0.01 };
    let k = Math.floor(Math.log10(top)) - 1;
    for (;; k++) {
      for (const m of [1, 2, 5]) {
        const step = m * 10 ** k;
        if (Math.ceil(top / step) <= 5) return { step, max: Math.ceil(top / step) * step };
      }
    }
  });
  const yMax = $derived(scale.max);
  const ticks = $derived(Array.from({ length: Math.round(yMax / scale.step) + 1 }, (_, i) => i * scale.step));
  const y = (v) => MT + innerH - (v / yMax) * innerH;
  const fmt = (v) => (v == null ? '–' : v.toFixed(3));
  // On the baseline a round reads by its number; a single session by its day.
  const shortDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
  const xLabel = (p) => (p.round != null ? `R${p.round}` : shortDay(p.date) || p.tick || '');
  const path = $derived(shown.map((p, i) => (p.value == null ? null : `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`))
    .reduce((d, pt) => (pt == null ? d + '|' : d ? d + ' ' + pt : pt), '')
    .split('|').filter(Boolean).map((seg) => 'M' + seg.replace(/ /g, ' L')).join(' '));

  // ---- The hover layer ----
  let hover = $state(null); // index into `shown`
  let box = $state();
  function nearest(e) {
    if (!shown.length) return null;
    const r = box.getBoundingClientRect();
    const px = e.clientX - r.left;
    let best = 0;
    for (let i = 1; i < shown.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    return best;
  }
  function onKey(e) {
    if (e.key === 'ArrowLeft') { hover = Math.max(0, (hover ?? shown.length) - 1); e.preventDefault(); }
    if (e.key === 'ArrowRight') { hover = Math.min(shown.length - 1, (hover ?? -1) + 1); e.preventDefault(); }
    if (e.key === 'Escape') hover = null;
  }
  const at = $derived(hover == null ? null : shown[hover]);
  // The readout keeps to the box: it sits right of the hairline on the left
  // half of the chart and left of it on the right half.
  const tipLeft = $derived(hover != null && x(hover) > width / 2);
  const last = $derived(shown.at(-1) ?? null);
</script>

<div class="rate-chart">
  <div class="rate-tools" role="group" aria-label="Races shown">
    {#each options as o (o.n)}
      <button type="button" class={['range', { on: o.n === n }]} aria-pressed={o.n === n} onclick={() => (want = o.n)}>{o.label}</button>
    {/each}
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div class="plot" bind:this={box} bind:clientWidth={measured} tabindex="0" role="img"
    aria-label="{label} over the last {shown.length} sessions, {fmt(shown[0]?.value)} to {fmt(last?.value)}"
    onpointermove={(e) => (hover = nearest(e))} onpointerleave={() => (hover = null)} onkeydown={onKey} onblur={() => (hover = null)}>
      <svg viewBox="0 0 {width} {H}" aria-hidden="true">
        <!-- Gridlines and the scale, one shade off the surface. -->
        {#each ticks as t (t)}
          <line class="grid" x1={ML} x2={ML + innerW} y1={y(t)} y2={y(t)} />
          <text class="ytick" x={ML - 8} y={y(t)} dominant-baseline="middle" text-anchor="end">{t.toFixed(3)}</text>
        {/each}
        <!-- Each session on the baseline, by its round, except over a long run. -->
        {#if !dense}
          {#each shown as p, i (p.id)}
            <text class={['xtick', { on: i === hover }]} x={x(i)} y={H - 8} text-anchor="middle">{xLabel(p)}</text>
          {/each}
        {/if}
        {#if hover != null}
          <line class="hair" x1={x(hover)} x2={x(hover)} y1={MT} y2={MT + innerH} />
        {/if}
        <path class="line" d={path} />
        {#each shown as p, i (p.id)}
          {#if p.value != null}
            <circle class={['dot', { on: i === hover }]} cx={x(i)} cy={y(p.value)} r="4" />
          {/if}
        {/each}
        <!-- The latest figure, named at the line's end. -->
        {#if last?.value != null && hover == null}
          <text class="end-label" x={x(shown.length - 1)} y={y(last.value) - 10} text-anchor={shown.length > 1 ? 'end' : 'middle'}>{fmt(last.value)}</text>
        {/if}
      </svg>
      {#if at}
        <div class="tip" style:left="{x(hover)}px" style:top="{MT}px" class:left={tipLeft}>
          <div class="tip-value">{fmt(at.value)}</div>
          <div class="tip-name">{at.title}</div>
          {#if at.date}<div class="tip-sub">{fmtDate(at.date)}</div>{/if}
          {#if at.own != null}<div class="tip-sub">{ownLabel} {fmt(at.own)}</div>{/if}
        </div>
      {/if}
  </div>
</div>

<style>
  .rate-chart { margin: 0.9rem 0 0; min-width: 0; }
  .rate-tools { display: flex; gap: 0.35rem; flex-wrap: wrap; margin: 0 0 0.5rem; }
  .range {
    background: none; border: 1px solid var(--border); border-radius: var(--radius); color: var(--muted);
    font-family: var(--display); font-weight: 500; text-transform: uppercase; letter-spacing: 0.1em; font-size: 0.74rem;
    padding: 0.3rem 0.6rem; cursor: pointer;
  }
  .range:hover { color: var(--text); border-color: var(--rule-strong); }
  .range.on { color: var(--text); border-color: var(--text); }

  .plot { position: relative; outline: none; touch-action: pan-y; }
  .plot:focus-visible { box-shadow: 0 0 0 2px var(--rule-strong); }
  /* Until the box is measured the chart scales to fit it; after, it is drawn at its width. */
  svg { display: block; width: 100%; height: auto; overflow: visible; }
  .grid { stroke: var(--border); stroke-width: 1; }
  .ytick, .xtick { fill: var(--muted); font-family: var(--display); font-size: 0.72rem; font-variant-numeric: tabular-nums; }
  .xtick { letter-spacing: 0.06em; }
  .xtick.on { fill: var(--text); }
  .hair { stroke: var(--rule-strong); stroke-width: 1; }
  .line { fill: none; stroke: var(--accent-ink); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .dot { fill: var(--accent-ink); stroke: var(--bg); stroke-width: 2; }
  .dot.on { r: 5; }
  .end-label { fill: var(--text); font-family: var(--display); font-weight: 600; font-size: 0.82rem; font-variant-numeric: tabular-nums; }

  /* The readout, over the hairline's top. */
  .tip {
    position: absolute; transform: translate(10px, 0); pointer-events: none; z-index: 2;
    background: var(--panel); border: var(--rule); border-radius: var(--radius); box-shadow: var(--shadow);
    padding: 0.5rem 0.7rem; min-width: 9rem; white-space: nowrap;
  }
  .tip.left { transform: translate(calc(-100% - 10px), 0); }
  .tip-value { font-family: var(--display); font-weight: 600; font-size: 1.3rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .tip-name { font-size: 0.88rem; margin-top: 0.15rem; }
  .tip-sub { color: var(--muted); font-size: 0.8rem; font-variant-numeric: tabular-nums; }

</style>

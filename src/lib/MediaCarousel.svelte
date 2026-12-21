<script>
  // One frame of the club's newest photos, 16:9, three quarters of the page
  // wide with an arrow either side, moving on by itself every few seconds;
  // the arrows and the dots beneath move it by hand, and so does a swipe
  // across it (on a phone, the only way). Each photo leads to its race. The carousel holds while the pointer or focus is on it, while the
  // tab is hidden, and altogether for a reader who asks for less motion.
  import { onMount } from 'svelte';

  let { items = [], every = 6000 } = $props();
  let index = $state(0);
  let held = $state(false); // the pointer or focus is on it
  let hidden = $state(false); // the tab is in the background
  let stillness = $state(false); // prefers-reduced-motion

  const n = $derived(items.length);
  const current = $derived(items[index] ?? null);

  const go = (i) => { index = ((i % n) + n) % n; };

  // A swipe across the frame moves it on by hand: a touch that travels this
  // far sideways, and further sideways than up or down, is a swipe. The tap
  // that would follow it is not a tap on the photo's link.
  const SWIPE_PX = 40;
  let touch = null;
  let swiped = false;
  const touchStart = (e) => { const t = e.changedTouches[0]; touch = { x: t.clientX, y: t.clientY }; swiped = false; };
  const touchEnd = (e) => {
    if (!touch) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return;
    swiped = true;
    go(index + (dx < 0 ? 1 : -1));
  };
  const picClick = (e) => { if (swiped) { e.preventDefault(); swiped = false; } };

  onMount(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = () => (stillness = mq.matches);
    const onVisible = () => (hidden = document.hidden);
    onMotion(); onVisible();
    mq.addEventListener('change', onMotion);
    document.addEventListener('visibilitychange', onVisible);
    return () => { mq.removeEventListener('change', onMotion); document.removeEventListener('visibilitychange', onVisible); };
  });

  // The clock: restarted on every move so a hand-turned slide gets its full
  // stay, stopped while anything holds the carousel.
  $effect(() => {
    void index;
    if (n < 2 || held || hidden || stillness) return;
    const t = setTimeout(() => go(index + 1), every);
    return () => clearTimeout(t);
  });
</script>

{#if n}
  <div class="carousel" aria-roledescription="carousel" aria-label="Recent photos"
       onpointerenter={() => (held = true)} onpointerleave={() => (held = false)}
       onfocusin={() => (held = true)} onfocusout={() => (held = false)}>
    {#if n > 1}
      <button class="arrow prev" type="button" aria-label="Previous" onclick={() => go(index - 1)}>‹</button>
    {/if}
    <div class="stage" ontouchstart={touchStart} ontouchend={touchEnd} ontouchcancel={() => (touch = null)}>
      {#each items as m, i (m.key)}
        <div class={['slide', { active: i === index }]} inert={i !== index} aria-hidden={i !== index}>
          <a class="pic" href={m.href} onclick={picClick}><img src={m.image} alt={m.caption} loading={i === 0 ? 'eager' : 'lazy'}></a>
        </div>
      {/each}
    </div>
    <div class="bar">
      <p class="cap" aria-live={held || stillness ? 'polite' : 'off'}>
        <span class="text" title={current.caption}>{current.caption}</span>
      </p>
      {#if n > 1}
        <div class="dots" role="tablist" aria-label="Slides">
          {#each items as m, i (m.key)}
            <button class={['dot', { on: i === index }]} type="button" role="tab" aria-selected={i === index} aria-label={`Slide ${i + 1} of ${n}`} onclick={() => go(i)}></button>
          {/each}
        </div>
      {/if}
    </div>
    {#if n > 1}
      <button class="arrow next" type="button" aria-label="Next" onclick={() => go(index + 1)}>›</button>
    {/if}
  </div>
{/if}

<style>
  /* The frame in the middle three quarters, an arrow centred on it in each
     margin, the caption and dots under the frame. */
  .carousel { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 75%) minmax(0, 1fr); grid-template-rows: auto auto; align-items: center; column-gap: 1rem; min-width: 0; }
  .stage { grid-column: 2; grid-row: 1; }
  .bar { grid-column: 2; grid-row: 2; }
  .arrow { grid-row: 1; justify-self: center; }
  /* The frame: every slide stacked in it, the active one shown, the rest
     faded out beneath and inert. */
  /* touch-action keeps a sideways swipe for the carousel and leaves scrolling up and down to the page. */
  .stage { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 28px; background: var(--panel); touch-action: pan-y; }
  .slide { position: absolute; inset: 0; opacity: 0; transition: opacity 0.6s ease; }
  .slide.active { opacity: 1; }
  @media (prefers-reduced-motion: reduce) { .slide { transition: none; } }
  .pic { position: relative; display: block; width: 100%; height: 100%; }
  .pic img { width: 100%; height: 100%; object-fit: cover; display: block; filter: saturate(0.9); transition: filter 0.25s; }
  .pic:hover img { filter: saturate(1.05); }

  /* Beneath: which race the frame shows on the left, the dots on the right. */
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-top: 0.7rem; min-width: 0; }
  .cap { margin: 0; min-width: 0; font-family: var(--display); font-size: 0.8rem; letter-spacing: 0.08em; text-transform: uppercase; }
  .text { display: block; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .arrow {
    width: 2.5rem; height: 2.5rem; padding: 0 0 0.2rem; border: 1px solid var(--rule-strong); border-radius: 50%;
    background: none; color: var(--text); font-size: 1.6rem; line-height: 1; cursor: pointer; transition: border-color 0.15s, color 0.15s;
  }
  .arrow:hover { color: var(--accent-ink); border-color: var(--accent); }
  .dots { display: flex; gap: 0.4rem; align-items: center; flex: 0 0 auto; padding: 0 0.25rem; }
  .dot { width: 0.5rem; height: 0.5rem; padding: 0; border: 0; border-radius: 50%; background: var(--rule-strong); cursor: pointer; transition: background 0.15s, transform 0.15s; }
  .dot:hover { background: var(--muted); }
  .dot.on { background: var(--accent); transform: scale(1.2); }

  /* A tablet or phone: the frame takes the width and the arrows sit over
     its left and right edges, centred on it. */
  @media (max-width: 860px) {
    .carousel { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto; column-gap: 0; }
    .stage { grid-column: 1; grid-row: 1; }
    .bar { grid-column: 1; grid-row: 2; }
    .arrow { grid-column: 1; grid-row: 1; z-index: 1; margin: 0 0.75rem; background: rgba(14, 14, 14, 0.7); border-color: transparent; color: #fff; }
    .arrow:hover { background: rgba(14, 14, 14, 0.9); border-color: transparent; color: #fff; }
    .arrow.prev { justify-self: start; }
    .arrow.next { justify-self: end; }
  }
  /* A phone: the frame runs edge to edge of the screen, square-cornered,
     over the page's gutters; the caption beneath keeps to the column. The
     reader swipes the frame, so there are no arrows and no dots. */
  @media (max-width: 640px) {
    .stage { width: auto; margin: 0 calc(-1 * var(--gutter)); border-radius: 0; }
    .dots, .arrow { display: none; }
  }
</style>

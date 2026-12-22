<script>
  import { goto } from '$app/navigation';
  import PageTitle from '$lib/PageTitle.svelte';
  import OverallTable from '$lib/OverallTable.svelte';
  import { eventTitle, eventMeta, resultsLink, photosOf } from '$lib/format.js';

  let { data } = $props();
  // Every race the club has run, newest first — or one season's, when the
  // picker names one (?season=). Each shows its top ten on points and links
  // to its own page for the rest.
  const d = $derived(data.results);
  const seasonName = $derived(d.seasons.find((s) => s.slug === d.season)?.name ?? null);
  const TOP = 10;
  // Each race's photos as a row of small thumbnails under its title, the
  // featured one first, up to THUMBS; the last tile counts the rest. Every
  // tile leads to the race's page, where the gallery is.
  const THUMBS = 6;
  const thumbs = (ev) => { const all = photosOf(ev.sub); return { shown: all.slice(0, THUMBS), more: Math.max(0, all.length - THUMBS) }; };

  // The three kinds of race can each be hidden; the count is what the list
  // holds for the season in view.
  let hidden = $state(new Set());
  const toggleKind = (id) => { const n = new Set(hidden); n.has(id) ? n.delete(id) : n.add(id); hidden = n; };
  const counts = $derived(Object.fromEntries(d.kinds.map((k) => [k.id, d.events.filter((e) => e.kind === k.id).length])));
  const shown = $derived(d.events.filter((e) => !hidden.has(e.kind)));
  // Scheduled rounds still to come close the list — they are league
  // sessions, so they hide with that kind.
  const upcoming = $derived(hidden.has('league') ? [] : d.upcoming);

  // A season re-runs the load.
  function pickSeason(e) {
    const v = e.currentTarget.value;
    goto(v ? `?season=${encodeURIComponent(v)}` : '/results', { replaceState: true, noScroll: true, keepFocus: true });
  }
  const EMPTY = $derived(seasonName ? `No races run in ${seasonName} yet.` : 'No races run yet. Results appear after the first round.');
</script>

<svelte:head><title>Results · Analog Racing Club</title></svelte:head>

<div class="page-head">
  <PageTitle inline>Results</PageTitle>
  {#if d.seasons.length}
    <div>
      <select class="series-pick" value={d.season ?? ''} onchange={pickSeason} aria-label="Season">
        <option value="">All seasons</option>
        {#each d.seasons as s (s.slug)}<option value={s.slug}>{s.name}</option>{/each}
      </select>
    </div>
  {/if}
</div>

{#if !d.events.length}
  <p class="empty">{EMPTY}</p>
{:else}
  <div class="kind-filter" role="group" aria-label="Kinds of race">
    {#each d.kinds as k (k.id)}
      <button type="button" class={['kind-chip', { off: hidden.has(k.id) }]} aria-pressed={!hidden.has(k.id)} onclick={() => toggleKind(k.id)}>
        {k.label}<span class="n">{counts[k.id]}</span>
      </button>
    {/each}
  </div>

  {#if !shown.length}
    <p class="empty">Every kind is hidden. Turn one back on to see its races.</p>
  {/if}

  <div class="result-list">
    {#each shown as ev (ev.id)}
      <article class="result-item">
        <h2 class="event-title"><a href={resultsLink(ev.id)}>{eventTitle(ev)}</a></h2>
        <p class="lp-sub event-meta">{eventMeta(ev)}</p>
        {#if ev.sub.images?.length}
          {@const t = thumbs(ev)}
          <div class="thumbs" aria-label="Photos">
            {#each t.shown as url, i (url)}
              <a class="thumb" href={resultsLink(ev.id)} title={`Photos from ${eventTitle(ev)}`}>
                <img src={url} alt={`Photo ${i + 1} from ${eventTitle(ev)}`} loading="lazy">
                {#if t.more && i === t.shown.length - 1}<span class="thumb-more">+{t.more}</span>{/if}
              </a>
            {/each}
          </div>
        {/if}
        <OverallTable sub={ev.sub} mult={ev.multiplier} limit={TOP} qualifyingPlaces={ev.qualifyingPlaces} cleanDrivers={data.cleanBySeason[ev.sub.stakeSeason ?? ev.season ?? ''] ?? []} />
        <p class="result-more"><a class="link" href={resultsLink(ev.id)}>Full results →</a></p>
      </article>
    {/each}
  </div>

  {#if upcoming.length}
    <section class="upcoming">
      <h3 class="section-title">Upcoming</h3>
      <ul>
        {#each upcoming as r (`${r.seriesSlug}:${r.round}`)}
          <li>{r.date || 'TBD'} · Round {r.round} · {r.track || 'TBD'}{d.season ? '' : ` · ${r.seriesName}`}</li>
        {/each}
      </ul>
    </section>
  {/if}
{/if}

<style>
  /* A race's photos: small 16:9 tiles in a row, wrapping on a narrow screen. */
  .thumbs { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: -0.5rem 0 1.25rem; }
  .thumb { position: relative; display: block; width: 7.5rem; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 6px; background: var(--panel); line-height: 0; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; filter: saturate(0.9); transition: filter 0.2s, transform 0.3s; }
  .thumb:hover img { filter: saturate(1.05); transform: scale(1.04); }
  /* The count of photos beyond the row, over the last tile. */
  .thumb-more {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    background: rgba(14, 14, 14, 0.6); color: var(--text); font-family: var(--display); font-weight: 600; font-size: 1rem; line-height: 1; letter-spacing: 0.04em;
  }
  @media (max-width: 640px) { .thumb { width: calc((100% - 1rem) / 3); } }
</style>

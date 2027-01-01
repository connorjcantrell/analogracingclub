<script>
  import { page } from '$app/state';
  import PageTitle from '$lib/PageTitle.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { definitionOf } from '$lib/concepts.js';
  import { fmtInstant } from '$lib/format.js';
  import { RECENT_DAYS, roundsText } from '$lib/poll-board.js';

  let { data } = $props();
  // Term summaries come from the concept graph (see $lib/concepts.js).
  const define = (slug, fallback) => definitionOf(page.data.terms, slug, fallback);
  const KIND = { 'car-poll': 'Car poll', 'track-poll': 'Track poll', 'schedule-poll': 'Schedule poll' };
  const what = (p) => (p.kind === 'schedule-poll' && p.championship ? `${p.championship}, round${p.rounds.length === 1 ? '' : 's'} ${roundsText(p.rounds)}` : KIND[p.kind]);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const when = (p) => (p.status === 'open' ? `Open, closes ${fmtInstant(p.closesAt)}` : p.status === 'scheduled' ? `Opens ${fmtInstant(p.opensAt)}` : `Closed ${fmtInstant(p.closesAt)}`);
</script>

<svelte:head><title>Polls · Analog Racing Club</title></svelte:head>

<div class="polls-page">
  <PageTitle>Polls<ConceptTip slug="polls-page" /></PageTitle>
  <p class="lp-sub">{define('poll', 'A named decision the club puts to its drivers.')} Polls that closed in the last {RECENT_DAYS} days stay listed.</p>

  <h3>Running</h3>
  {#if !data.active.length}
    <p class="empty">No poll is running.</p>
  {:else}
    <ul class="list">
      {#each data.active as p (p.slug)}
        <li>
          <a class="link name" href="/polls/{p.slug}">{p.name}</a>
          <span class={['tv-chip', `st-${p.status}`]}>{p.status === 'open' ? 'Open' : 'Scheduled'}</span>
          <span class="muted">{what(p)} · {when(p)} · {plural(p.ballots, 'ballot')}</span>
          {#if p.mine}<span class="muted">· you have placed {p.mine.placed} of {p.mine.points}</span>{/if}
          {#if p.note}<p class="muted note">{p.note}</p>{/if}
        </li>
      {/each}
    </ul>
    {#if !data.signedIn}<p class="muted">Sign in to place your stake points.</p>{/if}
  {/if}

  <h3>Recent</h3>
  {#if !data.recent.length}
    <p class="empty">No poll has closed lately.</p>
  {:else}
    <ul class="list">
      {#each data.recent as p (p.slug)}
        <li>
          <a class="link name" href="/polls/{p.slug}">{p.name}</a>
          <span class="tv-chip">Closed</span>
          <span class="muted">{what(p)} · {when(p)}</span>
          <p class="muted note">{p.winners.length ? `${p.winners.length === 1 ? 'Winner' : 'Winners'}: ${p.winners.join(', ')}` : 'No winner: no stake points were placed.'}{#if p.followedBy} · <a class="link" href="/polls/{p.followedBy.slug}">follow-on: {p.followedBy.name}</a>{/if}</p>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .polls-page { max-width: 760px; margin: 0 auto; }
  h3 { margin: 1.8rem 0 0.6rem; }
  .list { list-style: none; padding: 0; margin: 0; }
  .list li { padding: 0.8rem 0; border-top: 1px solid var(--border); }
  .name { font-weight: 600; margin-right: 0.5rem; }
  .note { margin: 0.3rem 0 0; font-size: 0.92rem; }
  .st-open { color: var(--green); border-color: var(--green); }
  .st-scheduled { color: var(--accent-ink); border-color: var(--accent); }
</style>

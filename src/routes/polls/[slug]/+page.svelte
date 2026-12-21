<script>
  import { invalidate } from '$app/navigation';
  import { page } from '$app/state';
  import PageTitle from '$lib/PageTitle.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import PollBoard from '$lib/PollBoard.svelte';
  import OpeningFinalPolls from '$lib/OpeningFinalPolls.svelte';
  import MiddleRoundsPoll from '$lib/MiddleRoundsPoll.svelte';
  import { definitionOf } from '$lib/concepts.js';
  import { pollPage } from '$lib/poll-board.js';

  let { data } = $props();
  // Term summaries come from the concept graph (see $lib/concepts.js).
  const define = (slug, fallback) => definitionOf(page.data.terms, slug, fallback);

  // The poll this page is for with any schedule polls held with it, by round,
  // and the layout that fits them. Two layouts have a component of their own:
  // the opening and final rounds (two polls held together), and the rounds
  // between (one poll that fills several). See pollPage.
  const shown = $derived(pollPage(data.polls));
  const polls = $derived(shown.polls);
  const pair = $derived(shown.layout === 'pair');
  const loginHref = $derived(`/login?returnTo=${encodeURIComponent(page.url.pathname)}`);
  // The server's clock against this one's, so the time left is the server's.
  const skew = $derived(new Date(data.now).getTime() - Date.now());

  // The tally is live: while a poll here is open the page asks for the polls
  // again every few seconds, and at once when the tab is looked at again. A
  // poll still to open is asked about now and then, so it opens by itself.
  const LIVE_MS = 4000, IDLE_MS = 30_000;
  let stale = $state(false);
  let asking = null;
  function refresh() {
    asking ??= invalidate('arc:poll').then(() => { stale = false; }, () => { stale = true; }).finally(() => { asking = null; });
    return asking;
  }
  const pace = $derived(polls.some((p) => p.status === 'open' || p.status === 'waiting') ? LIVE_MS
    : polls.some((p) => p.status === 'scheduled' || p.status === 'not-started') ? IDLE_MS : 0);
  $effect(() => {
    if (!pace) return;
    const id = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, pace);
    const seen = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', seen);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', seen); };
  });
</script>

<svelte:head>
  <title>{data.poll.name} · Analog Racing Club</title>
</svelte:head>

<div class="tv-head">
  <PageTitle inline>{shown.heading}</PageTitle>
</div>
<p class="lead">{define('poll', 'A named decision the club puts to its drivers: they place their stake points on its options, and one or more options win.')}<ConceptTip slug="stake-points" /></p>

{#if shown.layout === 'opening-final'}
  <div class="boards">
    <OpeningFinalPolls opening={polls[0]} final={polls[1]} signedIn={data.signedIn} linked={data.linked} {skew} {stale} {loginHref} {refresh} {define} />
  </div>
{:else if shown.layout === 'middle'}
  <div class="boards">
    <MiddleRoundsPoll poll={polls[0]} signedIn={data.signedIn} linked={data.linked} {skew} {stale} {loginHref} {refresh} {define} />
  </div>
{:else}
  <div class={['boards', { pair, single: !pair }]}>
    {#each polls as p (p.slug)}
      {#if p.note && !pair}<p class="poll-note">{p.note}</p>{/if}
      <PollBoard poll={p} signedIn={data.signedIn} linked={data.linked} {skew} {stale} titled={pair} {loginHref} {refresh} {define} />
    {/each}
  </div>
{/if}

<style>
  .lead { color: var(--muted); max-width: 70ch; margin: 1rem 0 0; line-height: 1.55; }
  .boards { margin-top: 1.8rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2.6rem; }
  .boards.single { max-width: 60rem; gap: 1.2rem; }
  .poll-note { margin: 0; padding-left: 0.8rem; border-left: 2px solid var(--rule-strong); color: var(--text); font-size: 0.95rem; line-height: 1.5; max-width: 60ch; }
  @media (min-width: 900px) {
    .boards.pair { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
  }
</style>

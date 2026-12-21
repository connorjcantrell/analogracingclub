<script>
  import { invalidate } from '$app/navigation';
  import { page } from '$app/state';
  import PageTitle from '$lib/PageTitle.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import PollBoard from '$lib/PollBoard.svelte';
  import { definitionOf } from '$lib/concepts.js';

  let { data } = $props();
  // Term summaries come from the concept graph (see $lib/concepts.js).
  const define = (slug, fallback) => definitionOf(page.data.terms, slug, fallback);

  // The poll this page is for, then any schedule polls held with it, by round.
  const polls = $derived([...data.polls].sort((a, b) => (a.rounds?.[0] ?? 0) - (b.rounds?.[0] ?? 0)));
  const pair = $derived(polls.length > 1);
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
  <PageTitle inline>{pair && polls[0].championship ? `${polls[0].championship.name}: schedule polls` : data.poll.name}</PageTitle>
</div>
<p class="lead">{define('poll', 'A named decision the club puts to its drivers: they place their stake points on its options, and one or more options win.')}<ConceptTip slug="stake-points" /></p>

<div class={['boards', { pair }]}>
  {#each polls as p (p.slug)}
    <PollBoard poll={p} signedIn={data.signedIn} linked={data.linked} {skew} {stale} titled={pair} {loginHref} {refresh} {define} />
  {/each}
</div>

<style>
  .lead { color: var(--muted); max-width: 70ch; margin: 1rem 0 0; line-height: 1.55; }
  .boards { margin-top: 1.8rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2.6rem; }
  .boards:not(.pair) { max-width: 60rem; }
  @media (min-width: 900px) {
    .boards.pair { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; }
  }
</style>

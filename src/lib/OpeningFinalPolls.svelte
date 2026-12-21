<script>
  // The opening and the final round of a championship, voted on at the same
  // time: two schedule polls with one window, one for each round. This is the
  // usual way a schedule starts, so it has a component of its own: the rounds
  // of the championship in a row with these two lit, one clock for both, and
  // the two polls side by side, each under its round with the admin's note for
  // it. A track fills one round only (the no-repeat rule), and the page says so
  // when the same track leads both.
  import PollBoard from '$lib/PollBoard.svelte';
  import PollClock from '$lib/PollClock.svelte';
  import RoundsStrip from '$lib/RoundsStrip.svelte';
  import { liveTally } from '$lib/poll-board.js';

  let { opening, final, signedIn = false, linked = false, skew = 0, stale = false, loginHref = '/login', refresh = async () => {}, define = () => undefined } = $props();
  const first = $derived(opening.rounds[0]);
  const last = $derived(final.rounds[0]);
  const sides = $derived([{ poll: opening, title: 'Opening round', round: first }, { poll: final, title: 'Final round', round: last }]);

  // The track that leads each round as the tally stands, to say when one leads both.
  const leader = (p) => liveTally(p.options, p.standing, p.mine?.allocations ?? {}).find((r) => r.points > 0) ?? null;
  const both = $derived.by(() => {
    if (opening.status !== 'open' || final.status !== 'open') return null;
    const a = leader(opening), b = leader(final);
    // The same track, whatever the layout each poll has it in.
    if (!a || !b || (a.track ?? a.key) !== (b.track ?? b.key)) return null;
    return a.label === b.label ? a.label : `${a.label} and ${b.label} are the same track, and it`;
  });
</script>

<section class="rounds-poll">
  <RoundsStrip count={opening.roundCount} lit={[first, last]} labels={{ [first]: 'Opening', [last]: 'Final' }} championship={opening.championship?.name} />
  <div class="shared">
    <PollClock poll={opening} {skew} {stale} {define} />
    <p class="rule" title={define('no-repeat-rule')}>Two polls, held together. You hold your stake points in each. A track fills one round only, in one layout: where both would place the same track, the round where it holds more stake points keeps it and the other takes its next track.</p>
    {#if both}<p class="both" role="status">{both} leads both rounds as it stands. It can fill only one of them.</p>{/if}
  </div>

  <div class="sides">
    {#each sides as side (side.poll.slug)}
      <div class="side">
        <h3>{side.title}<span class="of">Round {side.round} of {side.poll.roundCount}</span></h3>
        <!-- The admin's note for this round. -->
        {#if side.poll.note}<p class="poll-note">{side.poll.note}</p>{/if}
        <PollBoard poll={side.poll} plain {signedIn} {linked} {skew} {stale} {loginHref} {refresh} {define} />
      </div>
    {/each}
  </div>
</section>

<style>
  .shared { margin-top: 1rem; }
  .rule { margin: 0.7rem 0 0; color: var(--muted); font-size: 0.92rem; max-width: 70ch; line-height: 1.5; }
  .both { margin: 0.7rem 0 0; padding: 0.55rem 0.8rem; border-left: 3px solid var(--accent); background: var(--panel); color: var(--text); font-size: 0.95rem; max-width: 70ch; }
  .sides { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2.4rem; margin-top: 1.8rem; }
  @media (min-width: 900px) { .sides { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2.6rem; align-items: start; } }
  .side { min-width: 0; }
  h3 { display: flex; align-items: baseline; gap: 0.8rem; flex-wrap: wrap; margin: 0; font-size: 1.45rem; font-weight: 600; letter-spacing: 0.02em; color: var(--text); }
  .of { font-size: 0.8rem; font-weight: 500; letter-spacing: 0.14em; color: var(--accent-ink); }
  /* The note sits between the round's name and its options. */
  .poll-note { margin: 0.5rem 0 0; padding-left: 0.8rem; border-left: 2px solid var(--rule-strong); color: var(--text); font-size: 0.95rem; line-height: 1.5; max-width: 60ch; }
</style>

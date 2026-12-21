<script>
  // The rounds between the opening and the final, decided by one schedule
  // poll: it elects as many tracks as it has rounds, the ones with the most
  // stake points, and not their order, which is decided afterwards. It has a
  // component of its own: the rounds of the championship in a row with these
  // lit, the admin's note, and one board. A track elected for the opening or
  // the final round is not offered here, and a track is elected in one layout
  // only (the board marks a layout that is behind another of its track).
  import PollBoard from '$lib/PollBoard.svelte';
  import PollClock from '$lib/PollClock.svelte';
  import RoundsStrip from '$lib/RoundsStrip.svelte';

  let { poll, signedIn = false, linked = false, skew = 0, stale = false, loginHref = '/login', refresh = async () => {}, define = () => undefined } = $props();
  const n = $derived(poll.rounds.length);
</script>

<section class="rounds-poll">
  <RoundsStrip count={poll.roundCount} lit={poll.rounds} championship={poll.championship?.name} />
  <div class="shared">
    <PollClock {poll} {skew} {stale} {define} />
    <p class="rule" title={define('no-repeat-rule')}>One poll fills {n} rounds: the {n} tracks with the most stake points get a round each. Which round each takes is decided afterwards. A track is on the schedule once, in one layout.</p>
    <!-- The admin's note for these rounds. -->
    {#if poll.note}<p class="poll-note">{poll.note}</p>{/if}
  </div>
  <div class="one">
    <PollBoard {poll} plain {signedIn} {linked} {skew} {stale} {loginHref} {refresh} {define} />
  </div>
</section>

<style>
  .shared { margin-top: 1rem; }
  .rule { margin: 0.7rem 0 0; color: var(--muted); font-size: 0.92rem; max-width: 70ch; line-height: 1.5; }
  .poll-note { margin: 0.8rem 0 0; padding-left: 0.8rem; border-left: 2px solid var(--rule-strong); color: var(--text); font-size: 0.95rem; line-height: 1.5; max-width: 60ch; }
  .one { margin-top: 1.2rem; max-width: 60rem; }
</style>

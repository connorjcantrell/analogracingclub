<script>
  // A poll's status and its time, on one line: the chip, the live mark while
  // it is open, and how long is left. For where one clock serves several
  // boards (polls held together share a window).
  import { fmtInstant } from '$lib/format.js';
  import { timeLeft } from '$lib/poll-board.js';

  let { poll, skew = 0, stale = false, define = () => undefined } = $props();
  const STATUS = { 'not-started': 'Not started', scheduled: 'Scheduled', open: 'Open', waiting: 'Waiting', closed: 'Closed' };
  let tick = $state(Date.now());
  $effect(() => {
    const id = setInterval(() => { tick = Date.now(); }, 1000);
    return () => clearInterval(id);
  });
  const msLeft = $derived(poll.closesAt ? new Date(poll.closesAt).getTime() - (tick + skew) : null);
  const msToOpen = $derived(poll.opensAt ? new Date(poll.opensAt).getTime() - (tick + skew) : null);
  const ended = $derived(poll.status === 'open' && msLeft != null && msLeft <= 0);
  const status = $derived(ended ? 'closed' : poll.status);
</script>

<p class="clock">
  <span class={['tv-chip', `st-${status}`]} title={define('poll-status')}>{STATUS[status]}</span>
  {#if poll.status === 'open' && !ended}
    <span class={['live', { stale }]} title={stale ? 'The tally could not be asked for just now. Trying again.' : 'The tally is asked for again every few seconds.'}><i></i>{stale ? 'Reconnecting' : 'Live'}</span>
    <strong class={{ soon: msLeft < 3600_000 }}>{timeLeft(msLeft)}</strong> <span>left. Closes {fmtInstant(poll.closesAt)}.</span>
  {:else if ended}
    <span>Closing: the result is being worked out.</span>
  {:else if poll.status === 'closed'}
    <span>Closed {fmtInstant(poll.closesAt)}.</span>
  {:else if poll.status === 'scheduled'}
    <strong>{timeLeft(msToOpen) ?? 'Now'}</strong> <span>until it opens. Opens {fmtInstant(poll.opensAt)}, closes {fmtInstant(poll.closesAt)}.</span>
  {:else if poll.status === 'not-started'}
    <span>Starts when the admin starts it.</span>
  {/if}
</p>

<style>
  .clock { display: flex; align-items: baseline; gap: 0.35rem 0.7rem; flex-wrap: wrap; margin: 0; color: var(--muted); font-size: 0.95rem; }
  .st-open { color: var(--green); border-color: var(--green); }
  .st-waiting, .st-scheduled, .st-not-started { color: var(--accent-ink); border-color: var(--accent); }
  strong { font-family: var(--display); font-weight: 600; font-size: 1.45rem; letter-spacing: 0.02em; color: var(--text); font-variant-numeric: tabular-nums; line-height: 1; }
  strong.soon { color: var(--accent-ink); }
  .live { display: inline-flex; align-items: center; gap: 0.45rem; font-family: var(--display); font-size: 0.8rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--green); }
  .live i { width: 0.5rem; height: 0.5rem; border-radius: 50%; background: currentColor; animation: beat 1.8s ease-in-out infinite; }
  .live.stale { color: var(--muted); }
  .live.stale i { animation: none; }
  @keyframes beat { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
  @media (prefers-reduced-motion: reduce) { .live i { animation: none; } }
</style>

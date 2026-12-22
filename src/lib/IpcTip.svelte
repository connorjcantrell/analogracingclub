<script>
  // The "Inc/corner" header as a dotted term that explains itself on hover,
  // focus or tap: what incidents per corner is, and what the two colours
  // a row and its figure can take mean. `scope` says what the rate covers: one race, a
  // championship's races, or a season's for stake, which changes the wording
  // of the green (whose median it is read against) and of the red (one race
  // over is a warning; the standings' rate is the one the limit is read on).
  // `short` is the header's phone-width label, where the column is narrow.
  import InfoTip from './InfoTip.svelte';
  import { IPC_LIMIT, IPC_GRACE_RACES } from './stake-rules.js';
  let { scope = 'race', label = 'Inc/corner', short = null, definition = null } = $props();
  const f = (v) => v.toFixed(3);
  const covers = { race: 'across this race’s sessions', season: 'across the championship’s races so far', stake: 'over this season’s races so far' }[scope];
  const field = { race: 'the field in this race', season: 'the field in this championship', stake: 'the club this season' }[scope];
</script>

<InfoTip label="What incidents per corner means">
  {#snippet button()}<span class="abbr">{#if short}<span class="long">{label}</span><span class="short">{short}</span>{:else}{label}{/if}</span>{/snippet}
  <p><strong>Incidents per corner</strong>: {definition ?? `a driver’s incident points divided by the corners they drove, ${covers}.`} Lower is cleaner. For reference, four incident points over a race comes to about 0.025, varying with the track.</p>
  <ul class="bands">
    <li><span class="swatch green"></span><span><strong>Green</strong>: the cleaner half of {field}, under its median rate. The deeper the green, the cleaner.{#if scope === 'stake'}{' '}Their points count for more.{/if}</span></li>
    <li><span class="swatch red"></span><span><strong>Red</strong>: {f(IPC_LIMIT)} and above, over the limit. {#if scope === 'race'}One race over is a warning; the rate the limit is read on is the one in the championship standings.{:else}A driver over it in the championship standings has {IPC_GRACE_RACES} races to bring it under. Still over after that, they sit out the rest of the season, and are welcome back the next.{/if}</span></li>
  </ul>
</InfoTip>

<style>
  .abbr { border-bottom: 1px dotted var(--muted); cursor: help; }
  /* The phone-width label stands in for the long one under 640px. */
  .short { display: none; }
  @media (max-width: 640px) { .long { display: none; } .short { display: inline; } }
  .bands { list-style: none; padding: 0; margin: 0.6rem 0 0; }
  .bands li { display: flex; gap: 0.55rem; align-items: flex-start; margin: 0.45rem 0 0; }
  .bands strong { color: var(--text); font-weight: 600; }
  /* The legend's marks are the two colours the figures are set in. */
  .swatch { flex: none; width: 0.6rem; height: 0.6rem; margin-top: 0.38em; border-radius: 50%; }
  .swatch.green { background: var(--green); }
  .swatch.red { background: var(--red); }
</style>

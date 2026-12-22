<script>
  import { page } from '$app/state';
  import { definitionOf } from './concepts.js';
  // Points across a round: the qualifying and feature positions (the heat is
  // left to its own tab — the grid it sets is implied by the feature result),
  // the places made up from the heat grid to the feature finish, laps led across
  // the round's races, ordered by total, and Points only when the round was
  // scored. The lap-led bonus is folded into Points; the Laps led header
  // explains it on hover. Shared by the
  // results page; the homepage feed's per-type posts render their own tables
  // (see FastFourPost / SpecialEventPost).
  import { driverName, sessionKindsOf, sessionLabel, roundTable, posCell, roundPositionsGained, signed, raceSessions } from './format.js';
  import DriverName from './DriverName.svelte';
  import IpcTip from './IpcTip.svelte';
  import { RESULT_CLEAN_TITLE as CLEAN_TITLE, eventCleanLevels, eventTally, ipcText, rowBand } from './stake-rules.js';

  // `cleanDrivers` is the custIds wearing the clean check in the event's season (see cleanDriverIds).
  let { sub, mult = 1, limit = Infinity, qualifyingPlaces = 0, cleanDrivers = [] } = $props();
  const cleanSet = $derived(new Set(cleanDrivers));
  // The session columns. The heat is left to its own tab, and with a single
  // race its finish is the table's own order, so that column goes too.
  const singleRace = $derived(raceSessions(sub.eventType).length === 1);
  const kinds = $derived(sessionKindsOf(sub.eventType).filter((k) => k !== 'sprint' && !(singleRace && k === 'feature')));
  const rows = $derived(roundTable(sub).slice(0, limit));
  const scored = $derived(roundTable(sub).some((d) => d.total !== 0));
  // Positions gained only when some grid slot was recorded (a standing-start
  // special with no grid has nothing to gain from).
  const gained = $derived(rows.some((d) => roundPositionsGained(d) != null));
  const lapsLed = (d) => raceSessions(sub.eventType).reduce((n, s) => n + (d[s.kind]?.lapsLead ?? 0), 0);
  // The lap-led bonus the round paid (session tables show finish points only),
  // named in the Laps led header's tooltip when the format pays one.
  const lapBonus = (d) => raceSessions(sub.eventType).reduce((n, s) => n + (d[s.kind]?.points?.bonus ?? 0), 0);
  const bonusPaid = $derived(Math.max(0, ...rows.map(lapBonus)));
  // Term summaries come from the concept graph (see ./concepts.js); the
  // hand-written text is what shows if the graph has no definition.
  const define = (slug, fallback) => definitionOf(page.data.terms, slug, fallback);
  const lapsLedTip = $derived(bonusPaid
    ? `Laps led across the round's races. ${define('lap-led-bonus', `Leading at least one lap earns a ${bonusPaid}-point bonus, paid once per round.`)} It is included in Points.`
    : "Laps led across the round's races");
  // The result's own green: drivers under the field's incidents-per-corner median in this event.
  const clean = $derived(eventCleanLevels(sub));
  // Incidents per corner across the round's races, shown when the layout's
  // corner count is on file.
  const tally = $derived(eventTally(sub));
  const ipc = (d) => tally.get(d.custId)?.ipc ?? null;
  const hasIpc = $derived(rows.some((d) => ipc(d) != null));
</script>

<table>
  <thead>
    <tr>
      <th class="pos">Pos</th>
      <th>Driver</th>
      <!-- `more` marks what a phone drops in the results list: everything but
           the deciding race's finish and the points. -->
      {#each kinds as k (k)}<th class={['num', { more: k !== 'feature' }]}>{sessionLabel(sub.eventType, k)}</th>{/each}
      {#if gained}<th class="num more" title={define('positions-gained', 'Places made up from the grid to the feature finish')}>Positions gained</th>{/if}
      <th class="num more" title={lapsLedTip}>Laps led</th>
      <!-- The rate stays on a phone's list: the result and clean driving side by side. -->
      {#if hasIpc}<th class="num"><IpcTip scope="race" definition={define('incidents-per-corner', null)} /></th>{/if}
      {#if scored}<th class="num" title={mult > 1 ? define('double-points') : undefined}>{mult > 1 ? 'Points 2×' : 'Points'}</th>{/if}
    </tr>
  </thead>
  <tbody>
    {#each rows as d, i (d.custId)}
      {@const led = lapsLed(d)}
      {@const b = rowBand({ ipc: ipc(d), level: clean[d.custId], scope: 'race', cleanTitle: CLEAN_TITLE })}
      <tr class={b.band} style:--clean={b.level > 0 ? b.level : undefined} title={b.title}>
        <td class="pos"><span class="pos-box">{i + 1}</span></td>
        <td class="drv"><DriverName name={driverName(d.name)} clean={cleanSet.has(d.custId)} /></td>
        {#each kinds as k (k)}<td class={['num', { more: k !== 'feature' }]}>{posCell(d[k])}</td>{/each}
        {#if gained}{@const g = roundPositionsGained(d)}<td class={['num', 'more', { muted: g == null }]}>{signed(g)}</td>{/if}
        <td class={['num', 'more', { muted: !led }]}>{led || '—'}</td>
        {#if hasIpc}{@const v = ipc(d)}<td class={['num', 'inc', { muted: v == null }]}>{ipcText(v)}</td>{/if}
        {#if scored}<td class="num total">{d.total * mult}</td>{/if}
      </tr>
    {/each}
  </tbody>
</table>

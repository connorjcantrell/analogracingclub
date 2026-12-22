<script>
  import { page } from '$app/state';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { definitionOf } from '$lib/concepts.js';
  import SeriesPicker, { hasChoices } from '$lib/SeriesPicker.svelte';
  import PageTitle from '$lib/PageTitle.svelte';
  import { driverName, trackName, resultsLink } from '$lib/format.js';
  import IpcTip from '$lib/IpcTip.svelte';
  import DriverName from '$lib/DriverName.svelte';
  import { ipcText, rowBand } from '$lib/stake-rules.js';
  // The green here is the championship's own: each driver's rate in the Inc
  // column against the field's median, over this championship's races alone.
  const CHAMP_CLEAN_TITLE = 'Cleaner than the field\'s median in this championship';
  const hasIpc = $derived(!!d?.standings.some((x) => x.ipc != null));

  let { data } = $props();
  // Term summaries come from the concept graph (see $lib/concepts.js).
  const define = (slug, fallback) => definitionOf(page.data.terms, slug, fallback);
  const d = $derived(data.standings);
  // Who wears the clean check: the season's stake rule (see cleanDriverIds).
  const cleanSet = $derived(new Set(d?.cleanDrivers ?? []));
  // The Fast Four tally only means something for a Fast Four series.
  const isFastFour = $derived(!!d?.series?.eventType?.display?.cards?.includes('fast-four'));
  // The picker already names the series when it shows, so the line beneath
  // repeats the name only when there is no picker.
  const showName = $derived(!hasChoices(data.pick));
  // Format shown as chips on that line.
  const metaChips = $derived.by(() => {
    const s = d?.series;
    if (!s) return [];
    const out = [s.typeLabel];
    if ((s.dropCount ?? 0) > 0) out.push(`Drops ${s.dropCount} lowest`);
    return out;
  });
  // Share of a driver's rounds that put them in the Fast Four (qualified in
  // the paying places), as a whole percentage.
  const fastFourPct = (x) => (x.starts ? `${Math.round(100 * (x.fastFours ?? 0) / x.starts)}%` : '—');
  // The last round run, out of the championship's rounds (scheduled plus any
  // extra seen), and the track it was at. The track links to that race.
  const roundsRun = $derived(d?.rounds.filter((r) => d.latest?.round == null || r <= d.latest.round).length ?? 0);
  const afterTrack = $derived(trackName({ track: d?.latest?.track }) || 'the latest round');
  const EMPTY = 'No results yet. Standings appear after the first round.';

  // On a phone the sheet shows position, driver, incidents per corner and total; tapping a row
  // opens the rest of its columns beneath it. Wide screens show every column
  // and ignore the toggle.
  let open = $state(new Set());
  const toggle = (id) => { const n = new Set(open); n.has(id) ? n.delete(id) : n.add(id); open = n; };
  const rowId = (x) => x.custId ?? x.displayName;
  const detail = (x) => [
    ['Starts', x.starts ?? 0],
    ...(isFastFour ? [['Fast Four', fastFourPct(x)]] : []),
    ['Top 10', x.top10 ?? 0],
    ['Top 5', x.top5 ?? 0],
    ['Wins', x.wins ?? 0],
    ['Laps led', x.lapsLed ?? 0],
  ];
</script>

<svelte:head><title>Standings · Analog Racing Club</title></svelte:head>

<div class="tv">
  <!-- Page title + season picker (picker only shows with more than one season). -->
  <div class="tv-head">
    <PageTitle inline>Standings<ConceptTip slug="standings" /></PageTitle>
    <div class="tv-pick"><SeriesPicker containers={data.pick.containers} value={data.pick.slug} /></div>
  </div>

  {#if d}
    <div class="tv-meta">
      {#if showName}<span class="tv-series">{d.series.name}</span>{/if}
      {#each metaChips as c (c)}<span class="tv-chip" title={c.startsWith('Drops') ? define('dropped-round') : undefined}>{c}</span>{/each}
    </div>
    {#if d.latest}
      <!-- The round these standings stand after, linking to that race's page. -->
      <p class="tv-after">After Round {roundsRun}/{d.rounds.length} · <a class="link" href={resultsLink(d.latest.id)}>{afterTrack}</a></p>
    {/if}
  {/if}

  {#if d?.standings.length}
    <div class="tv-board">
      <table class="tower">
        <thead>
          <tr>
            <th class="pos">Pos</th>
            <th class="drv">Driver</th>
            <th class="num more" title="Rounds entered">Starts</th>
            {#if isFastFour}<th class="num more" title="Share of rounds qualified in the Fast Four">Fast Four %</th>{/if}
            <th class="num more" title="Rounds finished in the overall top 10">Top 10</th>
            <th class="num more" title="Rounds finished in the overall top 5">Top 5</th>
            <th class="num more" title="Rounds won on the overall order">Wins</th>
            <th class="num more" title={define('lap-led')}>Laps Led</th>
            {#if hasIpc}<th class="num"><IpcTip scope="season" short="IPC" definition={define('incidents-per-corner', null)} /></th>{/if}
            <th class="num pts" title={define('standings')}>Total</th>
          </tr>
        </thead>
        <tbody>
          {#each d.standings as x, i (rowId(x))}
            {@const isOpen = open.has(rowId(x))}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
            {@const b = rowBand({ ipc: x.ipc, level: d.clean?.[x.custId], scope: 'season', cleanTitle: CHAMP_CLEAN_TITLE })}
            <tr class={['sheet-row', b.band, { open: isOpen }]} style:--clean={b.level > 0 ? b.level : undefined} title={b.title} onclick={() => toggle(rowId(x))}>
              <td class="pos"><span class="pos-box">{i + 1}</span>{#if x.change}<span class={['chg', x.change > 0 ? 'chg-up' : 'chg-down']}>{x.change > 0 ? '▲' : '▼'}{Math.abs(x.change)}</span>{/if}</td>
              <td class="drv"><DriverName name={driverName(x.displayName)} clean={cleanSet.has(x.custId)} /></td>
              <td class="num more">{x.starts ?? 0}</td>
              {#if isFastFour}<td class="num more">{fastFourPct(x)}</td>{/if}
              <td class="num more">{x.top10 ?? 0}</td>
              <td class="num more">{x.top5 ?? 0}</td>
              <td class="num more">{x.wins ?? 0}</td>
              <td class="num more">{x.lapsLed ?? 0}</td>
              {#if hasIpc}<td class={['num', 'inc', { muted: x.ipc == null }]}>{ipcText(x.ipc)}</td>{/if}
              <td class="num total">{x.total}</td>
            </tr>
            {#if isOpen}
              <tr class="detail">
                <td colspan="3">
                  <dl>
                    {#each detail(x) as [k, v] (k)}<div><dt>{k}</dt><dd>{v}</dd></div>{/each}
                  </dl>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p class="empty">{EMPTY}</p>
  {/if}

  <p class="format-note"><a class="link" href="/about#format">How the Fast Four format works →</a></p>
</div>

<style>
  /* Standings: a timing sheet. Site tokens, hairline rules, tabular figures;
     amber only on the sheet's top rule and the total column. */

  /* ---- Title + season picker row ---- */
  .tv-head {
    display: flex; align-items: flex-end; justify-content: space-between;
    gap: 1rem; flex-wrap: wrap; margin: 0;
  }

  /* ---- "After Round N" line ---- */
  .tv-meta:has(+ .tv-after) { margin-bottom: 0.4rem; }
  .tv-after { margin: 0 0 1.6rem; font-size: 0.98rem; color: var(--muted); }

  /* ---- The sheet ---- */
  .tv-board { overflow-x: auto; border-top: 1px solid var(--accent); }
  table.tower { width: 100%; border-collapse: collapse; }
  table.tower thead th {
    color: var(--muted); font-family: var(--display); font-weight: 500;
    font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.12em;
    text-align: left; padding: 0.7rem 0.75rem;
    border-bottom: 1px solid var(--rule-strong); white-space: nowrap;
  }
  table.tower thead th.num { text-align: right; }
  table.tower thead th .round-link { color: inherit; text-decoration: none; }
  table.tower thead th .round-link:hover { color: var(--text); }

  table.tower td {
    padding: 0.6rem 0.75rem; border-bottom: var(--rule);
    color: var(--text); font-variant-numeric: tabular-nums;
  }
  table.tower td.num { text-align: right; }
  table.tower tbody tr:last-child td { border-bottom: 0; }
  table.tower td.drv {
    font-family: var(--display); font-weight: 500; letter-spacing: 0.02em;
    font-size: 1.1rem;
  }

  td.pos { width: 3rem; }
  /* The position and, close by its side, the places moved since the last round. */
  .pos-box {
    display: inline-block; min-width: 1.15rem;
    font-family: var(--display); font-weight: 500; font-size: 1rem;
    font-variant-numeric: tabular-nums; color: var(--muted);
  }
  tbody tr:hover .pos-box { color: var(--text); }
  td.pos .chg { margin-left: 0.15rem; }

  /* The points figure, heavier and larger than the row, in the page's own ink:
     amber here sat beside the incidents-per-corner warning and blurred it. */
  table.tower td.total {
    font-family: var(--display); font-weight: 600;
    color: var(--text); font-size: 1.1rem;
  }
  /* Clean driving beside the result: the rate in the muted ink, the total in full. */
  td.inc { font-family: var(--display); font-weight: 500; color: var(--muted); }
  /* A row in a band sets its rate in the band's ink (see app.css --rate-ink);
     selector matched to table.tower td above, which would otherwise win. */
  table.tower tr.clean td.inc, table.tower tr.over td.inc { color: var(--rate-ink); }
  td.dropped { color: var(--muted); text-decoration: line-through; }
  td.muted { color: var(--muted); }

  /* ---- Link out to the format page ---- */
  .format-note { margin: 2rem 0 0; font-size: 0.98rem; }

  /* ---- Phone: three columns, tap a row for the rest ---- */
  tr.detail { display: none; }
  @media (max-width: 640px) {
    table.tower th, table.tower td { white-space: nowrap; }
    /* The site's phone rule makes tables scrollable blocks; three columns fit,
       so this one stays a real table at full width. */
    table.tower { display: table; width: 100%; }
    table.tower .more { display: none; }
    table.tower td.drv { width: 100%; white-space: normal; }
    tr.sheet-row { cursor: pointer; }
    /* A tap leaves a touch screen's row in :hover, so the site's hover lift
       is cancelled here; the open row holds the lift instead, and a clean
       row keeps its green either way. */
    tr.sheet-row:hover td { background-image: none; }
    tr.sheet-row.open td { border-bottom: 0; background-image: linear-gradient(var(--hover), var(--hover)); }
    tr.detail { display: table-row; }
    tr.detail td { padding: 0 0.75rem 0.9rem; }
    tr.detail dl {
      margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.6rem 1rem;
      padding: 0.7rem 0 0; border-top: 1px dashed var(--border);
    }
    tr.detail dl div { display: grid; gap: 0.1rem; }
    tr.detail dt { font-family: var(--display); color: var(--muted); font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.1em; }
    tr.detail dd { margin: 0; font-family: var(--display); font-weight: 500; font-size: 1.05rem; font-variant-numeric: tabular-nums; }
  }
</style>

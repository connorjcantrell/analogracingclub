<script>
  import MediaStrip from '$lib/MediaStrip.svelte';
  import ClubRateChart from '$lib/ClubRateChart.svelte';
  import InfoTip from '$lib/InfoTip.svelte';
  import { driverName, eventTitle, eventMeta, resultsLink, roundTable } from '$lib/format.js';
  import { DISCORD_URL, IRACING_URL } from '$lib/links.js';
  import { CLEAN_TITLE, STAKE_CLEAN_TITLE, RESULT_CLEAN_TITLE, WINDOW_RACES, MIN_RACES, eventCleanLevels, eventTally, ipcText } from '$lib/stake-rules.js';

  let { data } = $props();

  // The club's incidents per corner over its last WINDOW_RACES races, the
  // same window the cleanest-drivers list is ranked on: the figure after the
  // latest race and its move since the race before lead; the chart beneath
  // shows it after each of those races, or more on request. Down is
  // cleaner, so a fall is green.
  // Under the chart, the club's cleanest drivers over its last WINDOW_RACES
  // races; a driver who ran fewer than MIN_RACES of them is provisional and
  // not ranked (the stake rule's own gate).
  const cleanestDrivers = $derived(data.cleanestDrivers ?? { of: 0, top: 5, drivers: [] });
  const CLEANEST_TITLE = 'Cleaner than the ranked field’s median';
  // The top few show; the rest of the ranking unfolds on request.
  let showAllClean = $state(false);
  const cleanRows = $derived(showAllClean ? cleanestDrivers.drivers : cleanestDrivers.drivers.slice(0, cleanestDrivers.top));
  const cleanRest = $derived(cleanestDrivers.drivers.length - cleanestDrivers.top);
  const clubRate = $derived(data.clubRate ?? []);
  const clubNow = $derived(clubRate.at(-1) ?? null);
  const clubMove = $derived.by(() => {
    const prev = clubRate.at(-2);
    if (!clubNow || !prev) return null;
    const r = Math.round((clubNow.value - prev.value) * 1000) / 1000;
    return r === 0 ? { dir: 'flat', text: 'No change' } : { dir: r < 0 ? 'down' : 'up', text: `${r < 0 ? '▼' : '▲'}${Math.abs(r).toFixed(3)}` };
  });

  // The latest race's top five on points. An unscored race (a single session
  // uploaded without a points format) is ordered by the deciding race's
  // finish instead, and the column says so.
  const latest = $derived(data.latest);
  const latestRows = $derived(latest ? roundTable(latest.sub).slice(0, data.top) : []);
  const scored = $derived(latestRows.some((r) => r.total !== 0));
  const finish = (r) => (r.feature?.finish ? `P${r.feature.finish}` : '—');

  const champ = $derived(data.championship);
  const standingsLink = $derived(champ ? `/standings?series=${encodeURIComponent(champ.series.slug)}` : '/standings');

  // The stake's top five this season, as the stake page orders them.
  const stake = $derived(data.stake);
  const stakeLink = $derived(stake ? `/stake?season=${encodeURIComponent(stake.season.slug)}` : '/stake');
  const pctText = (v) => `${v.toFixed(1)}%`;
  const racesText = (n) => `${n} ${n === 1 ? 'race' : 'races'}`;
  const arrow = (v) => (v > 0 ? '▲' : '▼');
  // A driver cleaner than the median sits on green in every sheet (see app.css
  // tr.clean), each sheet to its own scope: the latest race against its own
  // field, the championship over its rounds, the stake over the club's record.
  const rowAttrs = (lv, title) => ({ class: lv > 0 ? 'clean' : undefined, style: lv > 0 ? `--clean:${lv}` : undefined, title: lv > 0 ? title : undefined });
  const latestClean = $derived(latest ? eventCleanLevels(latest.sub) : {});
  // Each sheet pairs the result (position, points) with clean driving as
  // incidents per corner: over the race, over the championship, and over the
  // stake's rolling window.
  const latestTally = $derived(latest ? eventTally(latest.sub) : new Map());
  const latestIpc = (custId) => latestTally.get(custId)?.ipc ?? null;
  // The championship card's green is the championship's own (see standings).
  const CHAMP_CLEAN_TITLE = 'Cleaner than the field\'s median in this championship';
</script>

<svelte:head>
  <title>Analog Racing Club</title>
</svelte:head>

{#if clubNow}
  <!-- The club's clean driving, race by race, above the cards. -->
  <section class="club-rate">
    <div class="club-head">
      <p class="sched-round club-label">Club incidents per corner<InfoTip label="How the club rate is worked out">
        <p>Every incident the field picked up over every corner it took, laps times the layout’s corners per lap, across the club’s last {WINDOW_RACES} races. The chart shows the figure as it stood after each race; hover a point for that race on its own.</p>
      </InfoTip></p>
      <!-- The figure and its move since the race before stay together, so a
           phone keeps the delta beside the figure rather than on its own line. -->
      <span class="club-now">
        <span class="club-figure">{ipcText(clubNow.value)}</span>
        {#if clubMove}
          <span class={['club-move', { 'chg-up': clubMove.dir === 'down', 'chg-down': clubMove.dir === 'up' }]}>{clubMove.text}</span>
        {/if}
      </span>
    </div>
    <!-- The chart, with the cleanest drivers beside it on a wide screen and beneath it on a phone. -->
    <div class={['club-body', { paired: cleanestDrivers.drivers.length > 0 }]}>
    <ClubRateChart points={clubRate} initial={WINDOW_RACES} allLabel="All races" />
    {#if cleanestDrivers.drivers.length}
      <div class="cleanest">
        <p class="sched-round cleanest-label">Cleanest drivers<InfoTip label="How the cleanest drivers are ranked">
          <p>Each driver’s incidents over the corners they took across the club’s last {cleanestDrivers.of} races, lowest first. A driver who ran fewer than {MIN_RACES} of those races is provisional and not ranked yet.</p>
        </InfoTip></p>
        <table class="sheet">
          <thead><tr><th class="pos">Pos</th><th>Driver</th><th class="num" title="Races run of the club's last {cleanestDrivers.of}">Races</th><th class="num" title="Incidents per corner over those races">Inc/corner</th></tr></thead>
          <tbody>
            {#each cleanRows as x, i (x.custId)}
              <tr {...rowAttrs(x.level, CLEANEST_TITLE)}>
                <td class="pos">{i + 1}{#if x.posChange}<span class={['chg', x.posChange > 0 ? 'chg-up' : 'chg-down']}>{arrow(x.posChange)}{Math.abs(x.posChange)}</span>{/if}</td>
                <td class="drv">{driverName(x.displayName)}</td>
                <td class="num inc">{x.races}<span class="of">/{cleanestDrivers.of}</span></td>
                <td class="num total">{ipcText(x.ipc)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        {#if cleanRest > 0}
          <p class="card-more"><button type="button" class="link link-btn" aria-expanded={showAllClean} onclick={() => (showAllClean = !showAllClean)}>{showAllClean ? `Top ${cleanestDrivers.top} only` : `All ${cleanestDrivers.drivers.length} ranked drivers`} {showAllClean ? '↑' : '↓'}</button></p>
        {/if}
      </div>
    {/if}
    </div>
  </section>
{/if}

<div class="home-grid">
  <!-- The latest race: its top five, and the link to the rest. -->
  <section class="home-card">
    <p class="sched-round">Latest result</p>
    {#if latest}
      <h2 class="card-title"><a href={resultsLink(latest.id)}>{eventTitle(latest)}</a></h2>
      <p class="card-sub">{eventMeta(latest)}</p>
      <div class="card-body">
        <table class="sheet">
          <thead><tr><th class="pos">Pos</th><th>Driver</th><th class="num" title="Incidents per corner in this race">Inc/corner</th><th class="num">{scored ? 'Points' : 'Finish'}</th></tr></thead>
          <tbody>
            {#each latestRows as r, i (r.custId)}
              <tr {...rowAttrs(latestClean[r.custId] ?? 0, RESULT_CLEAN_TITLE)}><td class="pos">{i + 1}</td><td class="drv">{driverName(r.name)}</td><td class="num inc">{ipcText(latestIpc(r.custId))}</td><td class="num total">{scored ? r.total : finish(r)}</td></tr>
            {/each}
          </tbody>
        </table>
        <p class="card-more"><a class="link" href={resultsLink(latest.id)}>Full results →</a></p>
      </div>
    {:else}
      <p class="empty">No races run yet. Results appear after the first round.</p>
    {/if}
  </section>

  <!-- The championship: the current season's once it has raced, else the
       season before's; its top five after the rounds run so far. -->
  <section class="home-card">
    <p class="sched-round">Championship</p>
    {#if champ}
      <h2 class="card-title"><a href={standingsLink}>{champ.series.name}</a></h2>
      <p class="card-sub">After Round {champ.roundsRun} of {champ.roundsTotal}{champ.seasonName ? ` · ${champ.seasonName}` : ''}</p>
      <div class="card-body">
        <table class="sheet">
          <thead><tr><th class="pos">Pos</th><th>Driver</th><th class="num" title="Incidents per corner across the championship's races">Inc/corner</th><th class="num">Total</th></tr></thead>
          <tbody>
            {#each champ.standings as x, i (x.custId)}
              <tr {...rowAttrs(champ.clean?.[x.custId] ?? 0, CHAMP_CLEAN_TITLE)}>
                <td class="pos">{i + 1}{#if x.change}<span class={['chg', x.change > 0 ? 'chg-up' : 'chg-down']}>{x.change > 0 ? '▲' : '▼'}{Math.abs(x.change)}</span>{/if}</td>
                <td class="drv">{driverName(x.displayName)}</td>
                <td class="num inc">{ipcText(x.ipc)}</td>
                <td class="num total">{x.total}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <p class="card-more"><a class="link" href={standingsLink}>Full standings →</a></p>
      </div>
    {:else}
      <p class="empty">No championship standings yet. They appear after the first round.</p>
    {/if}
  </section>

  <!-- Stake: the season's top five on steering weight, with each driver's
       move in the order since the last session (the stake page shows the
       move in the figure itself). A driver under the race minimum holds a
       provisional stake, shown in the muted ink as the stake page does. -->
  <section class="home-card">
    <p class="sched-round">Stake</p>
    {#if stake}
      <h2 class="card-title"><a href={stakeLink}>{stake.season.name}</a></h2>
      <p class="card-sub">After {racesText(stake.races)}</p>
      <div class="card-body">
        {#if stake.drivers.length}
          <table class="sheet">
            <thead><tr><th class="pos">Pos</th><th>Driver</th><th class="num" title="Incidents per corner over this season's races">Inc/corner</th><th class="num">Stake</th></tr></thead>
            <tbody>
              {#each stake.drivers as x, i (x.custId)}
                <tr {...rowAttrs(x.clean ?? 0, STAKE_CLEAN_TITLE)}>
                  <td class="pos">{i + 1}{#if x.posChange}<span class={['chg', x.posChange > 0 ? 'chg-up' : 'chg-down']}>{arrow(x.posChange)}{Math.abs(x.posChange)}</span>{/if}</td>
                  <td class="drv">{driverName(x.displayName)}</td>
                  <td class="num inc">{ipcText(x.ipc)}</td>
                  <td class="num total">{#if x.eligible}{pctText(x.stake)}{:else}<span class="prov" title="Provisional: under {MIN_RACES} of the club’s last {WINDOW_RACES} races; removed at the season’s end unless they race more">{pctText(x.stake)}</span>{/if}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p class="empty">No one holds stake yet. It appears after the season's first race.</p>
        {/if}
        <p class="card-more"><a class="link" href={stakeLink}>Full stake →</a></p>
      </div>
    {:else}
      <p class="empty">No stake yet. It appears after the season's first race.</p>
    {/if}
  </section>
</div>

<!-- The newest race photos and videos, newest on the left. -->
{#if data.media.length}
  <section class="home-media">
    <div class="media-head">
      <p class="sched-round">From the track</p>
      <a class="link" href="/videos">All videos →</a>
    </div>
    <MediaStrip items={data.media} />
  </section>
{/if}

<!-- Where the club lives: the Discord, and iRacing itself. -->
<div class="home-links">
  <a class="btn mark-btn" href={DISCORD_URL} target="_blank" rel="noopener">
    <img class="on-dark" src="/assets/Discord-Symbol-White.svg" alt=""><img class="on-light" src="/assets/Discord-Symbol-Black.svg" alt="">
    <span>Join us on Discord</span>
  </a>
  <a class="btn mark-btn" href={IRACING_URL} target="_blank" rel="noopener">
    <img class="mark-mono" src="/assets/iracing.png" alt="">
    <span>Join iRacing</span>
  </a>
</div>

<style>
  /* Three cards in a row on a wide screen, stacked on a phone. Each is a
     label, a title, a line beneath, and a three-column sheet with a link on.
     The cards share the grid's rows (subgrid), so the sheets start on the
     same line whatever the titles above them wrap to. */
  /* The club rate above the cards: its label, the latest figure and its move
     on one line, the chart beneath, a rule under the lot. */
  .club-rate { margin: 0 0 2.5rem; padding: 0 0 2rem; border-bottom: var(--rule); }
  .club-head { display: flex; align-items: baseline; gap: 0.35rem 0.8rem; flex-wrap: wrap; }
  .club-label { margin: 0; }
  .club-now { display: inline-flex; align-items: baseline; gap: 0.5rem; white-space: nowrap; }
  .club-figure { font-family: var(--display); font-weight: 600; font-size: 1.8rem; line-height: 1; font-variant-numeric: tabular-nums; }
  .club-move { font-family: var(--display); font-weight: 500; font-size: 0.95rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .club-move.chg-up { color: var(--green); }
  .club-move.chg-down { color: var(--red); }
  /* The chart and, beside it, the cleanest five at a card's width; the pair
     stack on a tablet or phone. */
  .club-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.75rem 2.5rem; align-items: start; }
  .club-body.paired { grid-template-columns: minmax(0, 1fr) minmax(0, 24rem); }
  .club-body :global(.rate-chart) { min-width: 0; }
  .cleanest { min-width: 0; }
  /* A button dressed as the site's link (a.link in app.css). */
  .link-btn {
    background: none; border: 0; padding: 0; cursor: pointer; color: var(--accent-ink);
    font-family: var(--display); text-transform: uppercase; letter-spacing: 0.12em; font-size: 0.85rem; transition: color 0.15s;
  }
  .link-btn:hover { color: var(--accent-soft); }
  .cleanest-label { margin: 0 0 0.6rem; }
  .cleanest .of { color: var(--muted); font-size: 0.82rem; }

  .home-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 2.5rem; }
  .home-card { min-width: 0; display: grid; grid-template-rows: subgrid; grid-row: span 4; align-content: start; }
  .card-body { align-self: start; }
  .card-title { margin: 0.35rem 0 0.3rem; font-size: clamp(1.3rem, 2.4vw, 1.6rem); color: var(--text); line-height: 1.15; }
  .card-title a { color: inherit; text-decoration: none; }
  .card-title a:hover { color: var(--accent-ink); }
  .card-sub { margin: 0 0 1rem; color: var(--muted); font-size: 0.98rem; line-height: 1.5; }
  .card-more { margin: 1rem 0 0; font-size: 0.95rem; }
  /* The media strip under the cards: its label and the link to every video on one line. */
  .home-media { padding: 3rem 0 0; }
  .media-head { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; margin: 0 0 1rem; }

  /* The sheet: the standings page's timing-sheet look at a smaller size. */
  .sheet { width: 100%; border-collapse: collapse; border-top: 1px solid var(--accent); }
  .sheet th {
    color: var(--muted); font-family: var(--display); font-weight: 500;
    font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.12em;
    text-align: left; padding: 0.6rem 0.6rem; border-bottom: 1px solid var(--rule-strong); white-space: nowrap;
  }
  .sheet td { padding: 0.5rem 0.6rem; border-bottom: var(--rule); color: var(--text); font-variant-numeric: tabular-nums; }
  .sheet tbody tr:last-child td { border-bottom: 0; }
  .sheet .num { text-align: right; }
  .sheet th.pos, .sheet td.pos { width: 3rem; white-space: nowrap; }
  .sheet td.pos { font-family: var(--display); font-weight: 500; color: var(--muted); }
  .sheet td.drv { font-family: var(--display); font-weight: 500; letter-spacing: 0.02em; font-size: 1.05rem; }
  .sheet td.total { font-family: var(--display); font-weight: 600; font-size: 1.05rem; }
  /* A provisional driver's stake, in the muted ink and italic, as on the stake page. */
  .sheet td.total .prov { color: var(--muted); font-weight: 500; font-style: italic; }
  .sheet td.inc { font-family: var(--display); font-weight: 500; color: var(--muted); white-space: nowrap; }
  .chg { margin-left: 0.4rem; font-size: 0.72rem; letter-spacing: 0.02em; font-weight: 500; }
  .chg-up { color: var(--green); }
  .chg-down { color: var(--red); }

  /* The two marks as buttons under the cards; each mark in the ground's colour. */
  .home-links { display: flex; flex-wrap: wrap; gap: 0.8rem; padding: 2.5rem 0 0; }
  .mark-btn { display: inline-flex; align-items: center; gap: 0.7rem; padding: 0.7rem 1.3rem 0.7rem 1.1rem; }
  .mark-btn img { height: 18px; width: auto; display: block; }
  .mark-btn img.on-dark { display: var(--on-dark); }
  .mark-btn img.on-light { display: var(--on-light); }
  .mark-btn img.mark-mono { filter: invert(var(--invert-on-light)); }

  /* A tablet fits two across; the third card takes the row beneath. */
  @media (max-width: 960px) {
    .club-body.paired { grid-template-columns: minmax(0, 1fr); }
    .cleanest { max-width: 26rem; }
    .home-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2.5rem; }
    .home-card { grid-template-rows: auto; grid-row: auto; }
  }
  @media (max-width: 640px) {
    .home-grid { grid-template-columns: 1fr; }
    /* The site's phone rule makes tables scrollable blocks; three columns
       fit, so the sheets stay real tables at full width, like the standings
       and stake pages. The driver column takes the slack and wraps a long name. */
    .sheet { display: table; width: 100%; }
    .sheet th, .sheet td { padding: 0.6rem 0.75rem; }
    .sheet td.drv { width: 100%; white-space: normal; }
    .sheet td.pos { white-space: nowrap; }
    .sheet td.total { white-space: nowrap; }
    .home-links { padding-top: 2rem; }
    .mark-btn { flex: 1 1 100%; justify-content: center; }
  }
</style>

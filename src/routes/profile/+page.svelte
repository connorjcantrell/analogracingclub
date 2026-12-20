<script>
  import { goto } from '$app/navigation';
  import PageTitle from '$lib/PageTitle.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { driverName, fmtDate, ordinal, resultsLink } from '$lib/format.js';

  let { data } = $props();
  const me = $derived(data.me);
  const p = $derived(data.view?.profile ?? null);
  const name = $derived(driverName(data.driver?.displayName) || me.name || me.email);
  const pct = (x) => `${(x ?? 0).toFixed(1)}%`;
  const ipc = (x) => (x == null ? '-' : x.toFixed(3));
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const eventName = (e) => (e.round != null ? `Round ${e.round}` : e.title || 'Single session');
  function pickSeason(e) {
    goto(`?season=${encodeURIComponent(e.currentTarget.value)}`, { replaceState: true, noScroll: true, keepFocus: true });
  }
</script>

<svelte:head>
  <title>Profile · Analog Racing Club</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="tv-head">
  <PageTitle inline>{name}</PageTitle>
  {#if data.seasons.length > 1}
    <select class="series-pick" value={data.season?.slug} onchange={pickSeason} aria-label="Season">
      {#each data.seasons as s (s.slug)}<option value={s.slug}>{s.name}</option>{/each}
    </select>
  {/if}
</div>
<div class="tv-meta">
  <span class="tv-series">{me.email}</span>
  {#if data.driver}<span class="tv-chip">Driver account</span>{/if}
  {#if me.admin}<span class="tv-chip">Admin</span>{/if}
</div>

<div class="account-row">
  {#if me.admin}<a class="btn primary" href="/admin">Admin page</a>{/if}
  <a class="btn" href="/polls">Polls</a>
  <form method="post" action="/logout"><button class="btn" type="submit">Sign out</button></form>
</div>

{#if !data.driver}
  <p class="empty">This account is not linked to a driver, so it has no ranks to show and holds no stake points in polls.
    {#if me.admin}Link it to your driver on the admin page, under Driver accounts.{:else}Ask the admin to link it to your driver.{/if}</p>
{:else if !data.season}
  <p class="empty">No season exists yet.</p>
{:else if !p}
  <p class="empty">No events in {data.season.name} yet for {name}.</p>
{:else}
  {#if data.polls.length}
    <section class="open-polls">
      {#each data.polls as poll (poll.slug)}
        <a class="open-poll" href={`/polls#${poll.slug}`}>
          <span class="label">Open poll</span>
          <span class="poll-name">{poll.name}</span>
          <span class="muted">{poll.points ? `${poll.placed} of ${plural(poll.points, 'stake point')} placed` : 'You hold no stake points in this poll'} · closes {fmtDate(poll.closesAt)}</span>
        </a>
      {/each}
    </section>
  {/if}

  <section class="tiles" aria-label={`Ranks in ${data.season.name}`}>
    <div class="tile">
      <h3>Performance<ConceptTip slug="performance-rank" /></h3>
      <p class="big">{ordinal(p.performance.rank)} <span class="of">of {p.performance.of}</span></p>
      <p class="muted">{plural(p.performance.points, 'point')} paid in {data.season.name}</p>
    </div>
    <div class="tile">
      <h3>Cleanliness<ConceptTip slug="cleanliness-rank" /></h3>
      {#if p.cleanliness.rank != null}
        <p class="big">{ordinal(p.cleanliness.rank)} <span class="of">of {p.cleanliness.of}</span></p>
        <p class="muted">{ipc(p.cleanliness.ipc)} incidents per corner{p.cleanliness.cleanest ? ', the cleanest in the club' : ''}</p>
      {:else}
        <p class="big prov">Provisional</p>
        <p class="muted">{p.cleanliness.races} of {plural(p.cleanliness.needed, 'race')} needed for a rank, out of the club’s last {p.cleanliness.window}{p.cleanliness.ipc != null ? `. So far ${ipc(p.cleanliness.ipc)} incidents per corner` : ''}</p>
      {/if}
    </div>
    <div class="tile">
      <h3>Stake<ConceptTip slug="stake" /></h3>
      {#if p.stake.eligible}
        <p class="big">{pct(p.stake.stake)}</p>
        <p class="muted">{ordinal(p.stake.rank)} of {p.stake.of} drivers holding stake</p>
      {:else}
        <p class="big prov">{pct(p.stake.stake)}</p>
        <p class="muted">Provisional: {p.stake.entered} of {plural(p.stake.needed, 'race')} needed, out of the club’s last {p.stake.window}. A stake still provisional when the season closes is removed.</p>
      {/if}
    </div>
  </section>

  {#each data.view.championships as c (c.slug)}
    <section class="block">
      <h3>{c.name}<ConceptTip slug="standings" /></h3>
      <dl class="facts">
        <div><dt>Position</dt><dd>{ordinal(c.position)} <span class="of">of {c.of}</span></dd></div>
        <div><dt>Points</dt><dd>{c.total}</dd></div>
        <div><dt>Starts</dt><dd>{c.starts}</dd></div>
        <div><dt>Wins</dt><dd>{c.wins}</dd></div>
        <div><dt>Top 5</dt><dd>{c.top5}</dd></div>
        <div><dt>Top 10</dt><dd>{c.top10}</dd></div>
        <div><dt>Poles</dt><dd>{c.poles}</dd></div>
        <div><dt>Laps led</dt><dd>{c.lapsLed}</dd></div>
      </dl>
      <p class="more"><a class="link" href={`/standings?series=${encodeURIComponent(c.slug)}`}>Standings</a></p>
    </section>
  {/each}

  <section class="block">
    <h3>{data.season.name} events</h3>
    <table>
      <thead><tr><th>Event</th><th>Track</th><th>Date</th><th class="num">Finish</th><th class="num">Points</th><th class="num">Stake after</th></tr></thead>
      <tbody>
        {#each p.events as e (e.id)}
          <tr>
            <td><a class="link" href={resultsLink(e.id)}>{eventName(e)}</a></td>
            <td>{e.track ?? '-'}</td>
            <td class="muted">{fmtDate(e.date)}</td>
            <td class="num">{e.finish == null ? 'Did not race' : `P${e.finish}`}</td>
            <td class="num">{e.earned}</td>
            <td class="num">{pct(e.stake)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <p class="muted foot">{plural(p.record.events, 'event')}, {plural(p.record.wins, 'win')}, {p.record.top5} in the top 5, {p.record.top10} in the top 10{p.record.best != null ? `, best finish P${p.record.best}` : ''}.</p>
  </section>
{/if}

<style>
  .tv-head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
  .tv-meta { margin-bottom: 1.2rem; }
  .tv-series { text-transform: none; letter-spacing: 0; color: var(--muted); font-size: 0.95rem; }
  .account-row { display: flex; gap: 0.6rem; flex-wrap: wrap; align-items: center; margin-bottom: 2.4rem; }
  .account-row a.btn { text-decoration: none; display: inline-block; }
  .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--rule-strong); border-bottom: var(--rule); }
  .tile { padding: 1.3rem 1.4rem 1.4rem 0; }
  .tile + .tile { padding-left: 1.4rem; border-left: var(--rule); }
  .tile h3, .block h3 { font-size: 0.8rem; letter-spacing: 0.14em; color: var(--muted); font-weight: 500; }
  .big { margin: 0.5rem 0 0.3rem; font-family: var(--display); font-weight: 600; font-size: clamp(2.2rem, 5vw, 3rem); line-height: 1; color: var(--text); font-variant-numeric: tabular-nums; }
  .big.prov { font-size: clamp(1.4rem, 3vw, 1.8rem); color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; padding: 0.5rem 0 0.3rem; }
  .of { font-size: 0.42em; font-weight: 500; color: var(--muted); letter-spacing: 0.04em; }
  .tile p.muted { margin: 0; font-size: 0.9rem; }
  .block { margin-top: 2.6rem; }
  .block h3 { margin-bottom: 0.8rem; }
  .facts { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 0; margin: 0; border-top: 1px solid var(--rule-strong); border-bottom: var(--rule); }
  .facts div { padding: 0.8rem 0.6rem 0.9rem 0; }
  .facts dt { font-family: var(--display); font-size: 0.72rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }
  .facts dd { margin: 0.25rem 0 0; font-family: var(--display); font-weight: 600; font-size: 1.5rem; font-variant-numeric: tabular-nums; }
  .facts .of { font-size: 0.6em; }
  .more { margin: 0.8rem 0 0; }
  .foot { margin: 0.9rem 0 0; font-size: 0.9rem; }
  .open-polls { display: grid; gap: 0.6rem; margin-bottom: 2rem; }
  .open-poll { display: grid; gap: 0.15rem; padding: 0.9rem 1.1rem; border: 1px solid var(--accent); border-radius: 4px; text-decoration: none; color: var(--text); }
  .open-poll:hover { background: var(--accent-dim); }
  .open-poll .label { font-family: var(--display); font-size: 0.72rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--accent-ink); }
  .open-poll .poll-name { font-family: var(--display); font-weight: 600; font-size: 1.25rem; text-transform: uppercase; letter-spacing: 0.03em; }
  .open-poll .muted { font-size: 0.9rem; }
  @media (max-width: 720px) {
    .tiles { grid-template-columns: minmax(0, 1fr); }
    .tile, .tile + .tile { padding: 1.1rem 0; border-left: 0; }
    .tile + .tile { border-top: var(--rule); }
    .facts { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
</style>

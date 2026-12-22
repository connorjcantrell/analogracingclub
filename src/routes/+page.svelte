<script>
  // The homepage: the carousel of the newest photos across the top, the
  // last uploaded videos in a row beneath it, the last race's top eight,
  // the championship's, the next race as a banner, then the club's clean
  // driving figure.
  import { onMount } from 'svelte';
  import MediaCarousel from '$lib/MediaCarousel.svelte';
  import VideoStrip from '$lib/VideoStrip.svelte';
  import ClubRateChart from '$lib/ClubRateChart.svelte';
  import InfoTip from '$lib/InfoTip.svelte';
  import DriverName from '$lib/DriverName.svelte';
  import { driverName, resultsLink, fmtInstant, untilText, LEAGUE_TZ } from '$lib/format.js';
  import IpcTip from '$lib/IpcTip.svelte';
  import { RESULT_CLEAN_TITLE, WINDOW_RACES, ipcText, rowBand } from '$lib/stake-rules.js';

  let { data } = $props();

  // The banner, words only: the club's next Discord event when a bot reads
  // them and one is scheduled: the label over its name on one line, when and
  // where beneath, and the button to how to apply at the right (the event's
  // description and cover stay on Discord). Its start renders in
  // the league's zone from the server and in the viewer's own once the page
  // is in a browser, with the countdown while it is under a week off. Without
  // an event the banner is the season as it stands, and the same button.
  const upcoming = $derived(data.upcoming);
  let tz = $state(LEAGUE_TZ);
  let nowMs = $state(0);
  onMount(() => {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || LEAGUE_TZ;
    nowMs = Date.now();
    const t = setInterval(() => (nowMs = Date.now()), 60_000);
    return () => clearInterval(t);
  });
  const upcomingWhen = $derived(upcoming ? fmtInstant(upcoming.startsAt, tz) : '');
  const upcomingIn = $derived(upcoming && nowMs ? untilText(new Date(upcoming.startsAt).getTime() - nowMs) : null);
  const latest = $derived(data.latest);
  const champ = $derived(data.championship);
  // Who wears the clean check in each table's season.
  const latestClean = $derived(new Set(latest?.cleanDrivers ?? []));
  const champClean = $derived(new Set(champ?.cleanDrivers ?? []));
  const standingsLink = $derived(champ ? `/standings?series=${encodeURIComponent(champ.series.slug)}` : '/standings');
  const roundsText = (n) => `${n} ${n === 1 ? 'round' : 'rounds'}`;

  // The club's incidents per corner over its last WINDOW_RACES races: the
  // figure after the latest race and its move since the race before, the
  // chart beneath. Down is cleaner, so a fall is green.
  const clubRate = $derived(data.clubRate ?? []);
  const clubNow = $derived(clubRate.at(-1) ?? null);
  const clubMove = $derived.by(() => {
    const prev = clubRate.at(-2);
    if (!clubNow || !prev) return null;
    const r = Math.round((clubNow.value - prev.value) * 1000) / 1000;
    return r === 0 ? { dir: 'flat', text: 'No change' } : { dir: r < 0 ? 'down' : 'up', text: `${r < 0 ? '▼' : '▲'}${Math.abs(r).toFixed(3)}` };
  });

  // The two tables. A driver cleaner than the median has their rate in green
  // (see app.css tr.clean), each table to its own scope: the race against its
  // own field, the championship over its rounds, as the results and standings
  // pages show them.
  const arrow = (v) => (v > 0 ? '▲' : '▼');
  const finish = (r) => (r.finish ? `P${r.finish}` : '—');
  // A rate at or over the club's limit is red instead (see stake-rules.js rowBand).
  const rowAttrs = (ipc, lv, scope, title) => { const b = rowBand({ ipc, level: lv, scope, cleanTitle: title }); return { class: b.band ?? undefined, style: b.level > 0 ? `--clean:${b.level}` : undefined, title: b.title }; };
  const CHAMP_CLEAN_TITLE = 'Cleaner than the field\'s median in this championship';
</script>

<svelte:head>
  <title>Analog Racing Club</title>
</svelte:head>

<!-- A poll that is running, above everything else. Each has a page of its own. -->
{#if data.polls?.length}
  <section class="polls-running">
    {#each data.polls as p (p.slug)}
      <a class="poll-running" href={`/polls/${p.slug}`}>
        <span class="poll-eyebrow">Poll open</span>
        <strong>{p.name}</strong>
        <span class="poll-lead">{#if p.leading?.length}Leading: {p.leading.join(', ')}{:else}No stake points placed yet{/if}</span>
        <span class="poll-meta">Closes {fmtInstant(p.closesAt)}{#if p.points}{' · '}{p.placed} of {p.points} stake points placed{/if}</span>
        <span class="poll-go">{p.points ? 'Place your stake points' : 'See the poll'} →</span>
      </a>
    {/each}
  </section>
{/if}

<!-- The page runs in one column: the newest photos, the latest videos, the
     last race's top eight, then the championship's top eight. -->
<!-- The newest race photos, one at a time, the width of the page; they need no label. -->
{#if data.media.length}
  <section class="media">
    <MediaCarousel items={data.media} />
  </section>
{/if}

<!-- The last uploaded videos, one row of thumbnails, under the photos. -->
{#if data.videos.length}
  <section class={['home-section', 'home-videos', { first: !data.media.length }]}>
    <div class="block">
      <div class="block-head">
        <p class="sched-round">Latest videos</p>
      </div>
      <VideoStrip videos={data.videos} />
      <p class="block-foot"><a class="link" href="/videos">All videos →</a></p>
    </div>
  </section>
{/if}

<!-- The last race's top eight. -->
{#if latest}
  <section class={['home-section', { first: !data.media.length && !data.videos.length }]}>
    <div class="block">
      <div class="block-head">
        <p class="sched-round">Latest result</p>
      </div>
      <h2 class="block-title"><a href={resultsLink(latest.id)}>{latest.title}</a></h2>
      <p class="block-sub">{latest.meta}</p>
      <table class="sheet">
        <thead><tr><th class="pos">Pos</th><th>Driver</th><th class="num"><IpcTip scope="race" /></th><th class="num">{latest.scored ? 'Points' : 'Finish'}</th></tr></thead>
        <tbody>
          {#each latest.rows as r, i (r.custId)}
            <tr {...rowAttrs(r.ipc, r.clean, 'race', RESULT_CLEAN_TITLE)}><td class="pos">{i + 1}</td><td class="drv"><DriverName name={driverName(r.name)} clean={latestClean.has(r.custId)} /></td><td class="num inc">{ipcText(r.ipc)}</td><td class="num total">{latest.scored ? r.total : finish(r)}</td></tr>
          {/each}
        </tbody>
      </table>
      <p class="block-foot"><a class="link" href={resultsLink(latest.id)}>Full results →</a></p>
    </div>
  </section>
{/if}

<!-- The championship's top eight. -->
{#if champ}
  <section class={['home-section', { first: !data.media.length && !data.videos.length && !latest }]}>
    <div class="block">
      <div class="block-head">
        <p class="sched-round">Championship</p>
      </div>
      <h2 class="block-title"><a href={standingsLink}>{champ.series.name}</a></h2>
      <p class="block-sub">After Round {champ.roundsRun} of {champ.roundsTotal}{#if champ.lastRound?.track}{' at '}<a class="round-link" href={resultsLink(champ.lastRound.id)} title="Round {champ.lastRound.round ?? champ.roundsRun} results">{champ.lastRound.track}</a>{/if}</p>
      <table class="sheet">
        <thead><tr><th class="pos">Pos</th><th>Driver</th><th class="num"><IpcTip scope="season" /></th><th class="num">Points</th></tr></thead>
        <tbody>
          {#each champ.standings as x, i (x.custId)}
            <tr {...rowAttrs(x.ipc, champ.clean?.[x.custId] ?? 0, 'season', CHAMP_CLEAN_TITLE)}>
              <td class="pos">{i + 1}{#if x.change}<span class={['chg', x.change > 0 ? 'chg-up' : 'chg-down']}>{arrow(x.change)}{Math.abs(x.change)}</span>{/if}</td>
              <td class="drv"><DriverName name={driverName(x.displayName)} clean={champClean.has(x.custId)} /></td>
              <td class="num inc">{ipcText(x.ipc)}</td>
              <td class="num total">{x.total}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="block-foot"><a class="link" href={standingsLink}>Full standings →</a></p>
    </div>
  </section>
{/if}

<!-- The banner: the next race, or the season as it stands. -->
<section class={['home-section', { first: !data.media.length && !latest && !data.videos.length && !champ }]}>
  <div class="block hero">
  {#if upcoming}
    <p class="sched-round hero-label">{upcoming.live ? 'Happening now' : 'Next race'}{#if upcomingIn && !upcoming.live}{' '}<span class="hero-in">· {upcomingIn}</span>{/if}</p>
    <h1 class="hero-title" title={upcoming.name}><a href={upcoming.link} target="_blank" rel="noopener">{upcoming.name}</a></h1>
    <p class="hero-meta"><time datetime={upcoming.startsAt}>{upcomingWhen}</time>{#if upcoming.location}{' · '}{upcoming.location}{/if}</p>
    <p class="hero-actions"><a class="btn" href="/about#apply">How to apply</a></p>
  {:else if champ}
    <p class="sched-round hero-label">{champ.seasonName ?? 'This season'}</p>
    <h1 class="hero-title"><a href={standingsLink}>{champ.series.name}</a></h1>
    <p class="hero-meta">{champ.roundsRun} of {roundsText(champ.roundsTotal)} run{#if champ.lastRound?.track}{', the last at '}<a class="round-link" href={resultsLink(champ.lastRound.id)}>{champ.lastRound.track}</a>{/if}</p>
    <p class="hero-blurb">Nothing on the calendar yet. The next race is announced on the club's Discord.</p>
    <p class="hero-actions"><a class="btn" href="/about#apply">How to apply</a></p>
  {:else}
    <p class="sched-round hero-label">iRacing league</p>
    <h1 class="hero-title">Analog Racing Club</h1>
    <p class="hero-blurb">Races are announced on the Discord; results, standings and stake appear here as they run.</p>
    <p class="hero-actions"><a class="btn" href="/about#apply">How to apply</a></p>
  {/if}
  </div>
</section>

<!-- The club's clean driving, race by race, at the foot. -->
{#if clubNow}
  <section class="home-section club-rate">
    <div class="block">
      <div class="block-head">
        <p class="sched-round">Club incidents per corner<InfoTip label="How the club rate is worked out">
          <p>Every incident the field picked up over every corner it took, laps times the layout’s corners per lap, across the club’s last {WINDOW_RACES} races. The chart shows the figure as it stood after each race; hover a point for that race on its own.</p>
        </InfoTip></p>
      </div>
      <p class="club-now"><span class="club-figure">{ipcText(clubNow.value)}</span>{#if clubMove}<span class={['club-move', { 'chg-up': clubMove.dir === 'down', 'chg-down': clubMove.dir === 'up' }]}>{clubMove.text}</span>{/if}</p>
      <ClubRateChart points={clubRate} initial={WINDOW_RACES} allLabel="All races" height={170} />
    </div>
  </section>
{/if}

<style>
  /* Every section after the first opens with a hairline and the same air. */
  .home-section { margin: 3rem 0 0; padding: 2.75rem 0 0; border-top: var(--rule); }
  .home-section.first { margin-top: 0; padding-top: 0; border-top: 0; }

  /* The banner: the label, the title and the time and place (and any blurb)
     stacked on the left, the button centred on them at the right. It is a
     block, so it keeps to the tables' width (see .block below). */
  .hero { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 1.5rem; align-items: center; min-width: 0; }
  .hero-label { grid-column: 1; margin: 0 0 0.5rem; }
  .hero-title, .hero-meta, .hero-blurb { grid-column: 1; }
  .hero-actions { grid-column: 2; grid-row: 1 / 5; align-self: center; margin: 0; }
  .hero-in { color: var(--accent-ink); letter-spacing: 0.08em; }
  /* The title keeps to one line; a long event name is cut with an ellipsis
     and carried whole in the heading's tooltip. */
  .hero-title {
    margin: 0; font-family: var(--display); font-weight: 600; text-transform: uppercase; letter-spacing: 0.01em;
    font-size: clamp(1.5rem, 2.6vw, 2.1rem); line-height: 1.1; color: var(--text);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .hero-title a { color: inherit; text-decoration: none; }
  .hero-title a:hover { color: var(--accent-ink); }
  .hero-meta { margin: 0.35rem 0 0; color: var(--muted); font-size: 1rem; line-height: 1.5; }
  /* A line of prose under the season or the club, when there is no event. */
  .hero-blurb { margin: 0.35rem 0 0; color: var(--text); font-size: 1rem; line-height: 1.55; max-width: 52ch; }
  /* The last round's track in a line of prose, leading to its results. */
  .round-link { color: var(--text); text-decoration: underline; text-decoration-color: var(--rule-strong); text-underline-offset: 0.2em; }
  .round-link:hover { color: var(--accent-ink); text-decoration-color: currentColor; }

  /* The club rate at the foot: its label, the figure and its move, the chart beneath. */
  .club-now { display: flex; align-items: baseline; gap: 0.5rem; margin: 0 0 0.9rem; white-space: nowrap; }
  .club-figure { font-family: var(--display); font-weight: 600; font-size: clamp(1.2rem, 2vw, 1.45rem); line-height: 1.15; font-variant-numeric: tabular-nums; }
  .club-move { font-family: var(--display); font-weight: 500; font-size: 0.9rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .club-move.chg-up { color: var(--green); }
  .club-move.chg-down { color: var(--red); }
  .club-rate :global(.rate-chart) { min-width: 0; }

  /* The two tables, one after the other in the page's single column, each
     under its label with its title and the line beneath. */
  /* A table has only four columns, so its block (the title, the line
     beneath, the table and the link) keeps to four fifths of the column,
     centred on it as the photos are. The videos, the banner and the club
     rate are blocks too. */
  .block { width: 80%; min-width: 0; margin: 0 auto; }
  .block-head { margin: 0 0 0.5rem; }
  .block-head .sched-round { margin: 0; }
  /* The link to the full page, under what the block shows of it. */
  .block-foot { margin: 1rem 0 0; font-size: 0.95rem; }
  .block-title { margin: 0; font-size: clamp(1.2rem, 2vw, 1.45rem); color: var(--text); line-height: 1.15; }
  .block-title a { color: inherit; text-decoration: none; }
  .block-title a:hover { color: var(--accent-ink); }
  .block-sub { margin: 0.2rem 0 1rem; color: var(--muted); font-size: 0.98rem; line-height: 1.5; }
  .home-videos .block-head { margin-bottom: 1rem; }
  /* The videos: one row of four, whatever the width; on a phone the row
     scrolls sideways, each thumbnail most of the screen wide. */
  .home-videos :global(.videos) { grid-template-columns: repeat(4, minmax(0, 1fr)); }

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
  /* The rate in the muted ink, unless its row is in a band (see app.css --rate-ink). */
  .sheet td.inc { font-family: var(--display); font-weight: 500; color: var(--rate-ink, var(--muted)); white-space: nowrap; }
  .chg { margin-left: 0.4rem; font-size: 0.72rem; letter-spacing: 0.02em; font-weight: 500; }
  .chg-up { color: var(--green); }
  .chg-down { color: var(--red); }

  /* A tablet: the banner stacks, the title may wrap, the tables one under the other. */
  @media (max-width: 860px) {
    .hero { grid-template-columns: minmax(0, 1fr); }
    .hero-actions { grid-column: 1; grid-row: auto; margin-top: 1rem; justify-self: start; }
    .hero-title { white-space: normal; text-wrap: balance; }
  }
  @media (max-width: 640px) {
    .home-section { margin-top: 2.5rem; padding-top: 2rem; }
    .home-section.first { margin-top: 0; padding-top: 0; }
    .home-videos :global(.videos) {
      grid-template-columns: repeat(4, 72%); grid-auto-flow: column; overflow-x: auto; scroll-snap-type: x mandatory;
      margin: 0 calc(-1 * var(--gutter)); padding: 0 var(--gutter); scrollbar-width: none;
    }
    .home-videos :global(.video) { scroll-snap-align: start; }
    /* The site's phone rule makes tables scrollable blocks; four columns
       fit, so the sheets stay real tables, here at the full width. The
       driver column takes the slack and wraps a long name. */
    .block { width: 100%; }
    .sheet { display: table; width: 100%; }
    .sheet th, .sheet td { padding: 0.6rem 0.75rem; }
    .sheet td.drv { width: 100%; white-space: normal; }
    .sheet td.pos, .sheet td.total { white-space: nowrap; }
  }
  /* A running poll, above everything else on the page. */
  .polls-running { display: grid; gap: 0.8rem; margin: 0 0 2rem; }
  .poll-running { display: grid; grid-template-columns: 1fr auto; gap: 0.2rem 1.5rem; align-items: center; padding: 1rem 1.2rem; border: 1px solid var(--accent); border-radius: 4px; color: inherit; text-decoration: none; }
  .poll-running:hover { background: color-mix(in srgb, var(--accent) 8%, transparent); }
  .poll-eyebrow { grid-column: 1 / -1; color: var(--accent); font-family: var(--display); font-size: 0.75rem; letter-spacing: 0.1em; text-transform: uppercase; }
  .poll-running strong { font-family: var(--display); font-weight: 500; font-size: 1.25rem; text-transform: uppercase; letter-spacing: 0.03em; }
  .poll-lead { color: var(--text); font-size: 0.98rem; }
  .poll-go { grid-row: 2 / span 3; grid-column: 2; color: var(--accent); font-family: var(--display); text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.85rem; white-space: nowrap; }
  .poll-meta { color: var(--muted); font-size: 0.95rem; }
  @media (max-width: 640px) { .poll-running { grid-template-columns: 1fr; } .poll-go { grid-row: auto; grid-column: 1; margin-top: 0.3rem; } }
</style>

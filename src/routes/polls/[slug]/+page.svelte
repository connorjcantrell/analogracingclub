<script>
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import PageTitle from '$lib/PageTitle.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { definitionOf } from '$lib/concepts.js';
  import { readJson } from '$lib/api.js';
  import { fmtInstant } from '$lib/format.js';

  let { data } = $props();
  const polls = $derived(data.polls);
  // Term summaries come from the concept graph (see $lib/concepts.js).
  const define = (slug, fallback) => definitionOf(page.data.terms, slug, fallback);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const KIND = { 'car-poll': 'Car poll', 'track-poll': 'Track poll', 'schedule-poll': 'Schedule poll' };
  const STATUS = { 'not-started': 'Not started', scheduled: 'Scheduled', open: 'Open', waiting: 'Waiting', closed: 'Closed' };

  // Polls open now come first, then those to come, then closed ones. Schedule
  // polls of one championship that share a window sit side by side.
  const sections = $derived([
    { id: 'open', title: 'Open now', polls: polls.filter((p) => p.status === 'open' || p.status === 'waiting') },
    { id: 'scheduled', title: 'Coming up', polls: polls.filter((p) => p.status === 'scheduled' || p.status === 'not-started') },
    { id: 'closed', title: 'Closed', polls: polls.filter((p) => p.status === 'closed') },
  ].filter((s) => s.polls.length));
  function rows(list) {
    const out = [];
    const seen = new Map();
    for (const p of list) {
      const row = p.group ? seen.get(p.group) : null;
      if (row) row.push(p);
      else { const made = [p]; out.push(made); if (p.group) seen.set(p.group, made); }
    }
    for (const row of out) row.sort((a, b) => (a.rounds[0] ?? 0) - (b.rounds[0] ?? 0));
    return out;
  }

  const decides = (p) => (p.kind === 'schedule-poll'
    ? `Decides round${p.rounds.length === 1 ? '' : 's'} ${p.rounds.join(', ')} of ${p.roundCount} in ${p.championship?.name}`
    : p.feeds ? `Stage 1: narrows the field to ${p.winnerCount} for ${p.feeds.name}` : `${plural(p.winnerCount, 'winner')}`);
  const whenText = (p) => (p.status === 'not-started' ? 'Starts when the admin starts it'
    : p.status === 'scheduled' ? `Opens ${fmtInstant(p.opensAt)} · closes ${fmtInstant(p.closesAt)}`
    : p.status === 'closed' ? `Closed ${fmtInstant(p.closesAt)}` : `Closes ${fmtInstant(p.closesAt)}`);

  // ---- A driver's ballot ------------------------------------------------------
  // What is typed and not yet saved, per poll: option key → stake points.
  let drafts = $state({});
  let notes = $state({});
  const amount = (p, key) => drafts[p.slug]?.[key] ?? p.mine?.allocations?.[key] ?? 0;
  const placed = (p) => p.options.reduce((a, o) => a + amount(p, o.key), 0);
  const changed = (p) => p.slug in drafts;
  function setAmount(p, key, raw) {
    const n = Math.max(0, Math.trunc(Number(raw) || 0));
    drafts[p.slug] = { ...Object.fromEntries(p.options.map((o) => [o.key, amount(p, o.key)])), [key]: n };
    notes[p.slug] = null;
  }
  async function save(p) {
    const allocations = Object.fromEntries(p.options.map((o) => [o.key, amount(p, o.key)]));
    notes[p.slug] = { text: 'Saving…', kind: '' };
    const r = await fetch(`/api/polls/${encodeURIComponent(p.slug)}/ballot`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allocations }) });
    if (r.status === 401) { location.href = '/login?returnTo=%2Fpolls'; return; }
    const res = await readJson(r);
    if (!res.ok) { notes[p.slug] = { text: `Not saved: ${res.error}.`, kind: 'err' }; return; }
    delete drafts[p.slug];
    await invalidateAll();
    notes[p.slug] = { text: res.placed ? `Saved: ${res.placed} of ${plural(res.points, 'stake point')} placed. You can change this until the poll closes.` : 'Your ballot is withdrawn: no points are placed.', kind: 'ok' };
  }

  // ---- A closed poll's result -------------------------------------------------
  const top = (p) => Math.max(1, ...p.result.tally.map((r) => r.points));
  const wonAt = (p, key) => p.result.winners.find((w) => w.key === key) ?? null;
</script>

<svelte:head>
  <title>{data.poll.name} · Analog Racing Club</title>
</svelte:head>

<div class="tv-head">
  <PageTitle inline>{data.poll.name}</PageTitle>
</div>
<p class="lead">{define('poll', 'A named decision the club puts to its drivers: they place their stake points on its options, and one or more options win.')}<ConceptTip slug="stake-points" />
  {#if !data.signedIn}<a class="link" href={`/login?returnTo=${encodeURIComponent(page.url.pathname)}`}>Sign in</a> to place yours.
  {:else if !data.linked}This account is not linked to a driver, so it holds no stake points.{/if}</p>

{#if !polls.length}
  <p class="empty">No polls yet.</p>
{/if}

{#each sections as section (section.id)}
  <h3 class="section">{section.title}</h3>
  {#each rows(section.polls) as row (row[0].slug)}
    <div class={['poll-row', { pair: row.length > 1 }]}>
      {#each row as p (p.slug)}
        <article class="poll" id={p.slug}>
          <div class="poll-head">
            <h4>{p.name}</h4>
            <span class={['tv-chip', `st-${p.status}`]} title={define('poll-status')}>{STATUS[p.status]}</span>
          </div>
          <p class="meta">{KIND[p.kind]} · {decides(p)} · {whenText(p)}</p>
          {#if p.shortlistOf}<p class="meta" title={define('shortlist')}>Its options are the winners of {p.shortlistOf.name}.</p>{/if}

          {#if p.status === 'waiting'}
            <p class="note">This poll opens once {p.shortlistOf?.name} has closed and its winners are known.</p>
          {:else if (p.status === 'scheduled' || p.status === 'not-started') && !p.options.length}
            <p class="note">Its options will be the winners of {p.shortlistOf?.name}, once that poll has closed.</p>
          {:else if p.status === 'closed'}
            {#if !p.result.winners.length}<p class="note">No stake points were placed, so this poll has no winner.</p>{/if}
            <ol class="result">
              {#each p.result.tally as r (r.key)}
                {@const won = wonAt(p, r.key)}
                <li class={{ won }}>
                  <span class="opt">{r.label}{#if won}<span class="won-tag">{won.round != null ? `Round ${won.round}` : 'Winner'}</span>{/if}</span>
                  <span class="pts" title={`${plural(r.supporters, 'driver')} put points here`}>{r.points}</span>
                  <span class="bar-track"><span class="bar" style={`width:${(100 * r.points) / top(p)}%`}></span></span>
                </li>
              {/each}
            </ol>
            {#each p.result.passed as x (x.key)}
              <p class="note" title={define('no-repeat-rule')}>{x.label} was passed over here: it fills round {x.round} ({x.poll}).</p>
            {/each}
            {#if p.result.open.length}<p class="note">No track won round{p.result.open.length === 1 ? '' : 's'} {p.result.open.join(', ')}.</p>{/if}
            <p class="meta foot">{plural(p.ballots, 'ballot')}, {p.placed} of {p.held} stake points placed.</p>
          {:else if p.status === 'open' && p.mine?.points}
            <form class="ballot" onsubmit={(e) => { e.preventDefault(); save(p); }}>
              {#each p.options as o (o.key)}
                <label class="opt-row">
                  <span class="opt">{o.label}</span>
                  <input type="number" inputmode="numeric" min="0" max={p.mine.points} step="1" value={amount(p, o.key)}
                    oninput={(e) => setAmount(p, o.key, e.currentTarget.value)} aria-label={`Stake points on ${o.label}`}>
                </label>
              {/each}
              <div class="ballot-foot">
                <span class={['count', { over: placed(p) > p.mine.points }]}>{placed(p)} of {plural(p.mine.points, 'stake point')} placed{placed(p) > p.mine.points ? ': too many' : ''}</span>
                <button class="btn primary" type="submit" disabled={placed(p) > p.mine.points || (!changed(p) && p.mine.savedAt != null)}>{p.mine.savedAt ? 'Save changes' : 'Save ballot'}</button>
              </div>
              {#if notes[p.slug]}<p class={['msg', notes[p.slug].kind]}>{notes[p.slug].text}</p>
              {:else if p.mine.savedAt}<p class="msg">Your ballot was saved {fmtInstant(p.mine.savedAt)}.</p>{/if}
            </form>
          {:else}
            <ul class="options">
              {#each p.options as o (o.key)}<li>{o.label}</li>{/each}
            </ul>
            {#if p.status === 'open'}
              <p class="note">
                {#if !data.signedIn}<a class="link" href={`/login?returnTo=${encodeURIComponent(page.url.pathname)}`}>Sign in</a> to place your stake points.
                {:else if !data.linked}This account is not linked to a driver.
                {:else}You hold no stake points in this poll. They come from {p.stakeSeason.name}'s stake.{/if}
              </p>
              <p class="meta foot">{plural(p.ballots, 'ballot')} saved so far. The tally shows when the poll closes.</p>
            {/if}
          {/if}
        </article>
      {/each}
    </div>
  {/each}
{/each}

<style>
  .lead { color: var(--muted); max-width: 70ch; margin: 1rem 0 0; line-height: 1.55; }
  .section { margin: 2.6rem 0 0; padding-bottom: 0.6rem; border-bottom: 1px solid var(--rule-strong); font-size: 0.8rem; letter-spacing: 0.14em; color: var(--muted); font-weight: 500; }
  .poll-row { display: grid; grid-template-columns: minmax(0, 1fr); border-bottom: var(--rule); }
  .poll-row.pair { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .poll-row.pair .poll + .poll { border-left: var(--rule); padding-left: 1.6rem; }
  .poll-row.pair .poll:first-child { padding-right: 1.6rem; }
  .poll { padding: 1.4rem 0 1.5rem; scroll-margin-top: calc(var(--header-h, 80px) + 1rem); min-width: 0; }
  .poll-head { display: flex; align-items: baseline; gap: 0.7rem; flex-wrap: wrap; }
  .poll h4 { font-size: 1.45rem; font-weight: 600; letter-spacing: 0.02em; color: var(--text); }
  .st-open { color: var(--green); border-color: var(--green); }
  .st-waiting, .st-scheduled, .st-not-started { color: var(--accent-ink); border-color: var(--accent); }
  .meta { color: var(--muted); font-size: 0.9rem; margin: 0.4rem 0 0; }
  .meta.foot { margin-top: 0.9rem; }
  .note { margin: 0.9rem 0 0; font-size: 0.95rem; color: var(--muted); }
  .options { list-style: none; margin: 1rem 0 0; padding: 0; max-width: 34rem; }
  .options li { padding: 0.5rem 0; border-bottom: var(--rule); }
  .options li:last-child { border-bottom: 0; }
  .ballot { margin-top: 1rem; max-width: 34rem; }
  .opt-row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.4rem 0; border-bottom: var(--rule); }
  .opt-row input {
    width: 5rem; text-align: right; background: var(--bg); color: var(--text); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 0.4rem 0.55rem; font: inherit; font-variant-numeric: tabular-nums;
  }
  .opt-row input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .ballot-foot { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-top: 0.9rem; }
  .count { font-family: var(--display); font-size: 0.95rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
  .count.over { color: var(--red); }
  .ballot .btn:disabled { opacity: 0.45; cursor: default; }
  .result { list-style: none; margin: 1rem 0 0; padding: 0; max-width: 40rem; }
  .result li { display: grid; grid-template-columns: minmax(0, 1fr) 3rem; gap: 0.2rem 1rem; align-items: baseline; padding: 0.5rem 0 0.55rem; border-bottom: var(--rule); }
  .result li:last-child { border-bottom: 0; }
  .result .opt { color: var(--muted); }
  .result li.won .opt { color: var(--text); font-weight: 600; }
  .won-tag { margin-left: 0.6rem; font-family: var(--display); font-size: 0.72rem; font-weight: 500; letter-spacing: 0.12em; text-transform: uppercase; color: var(--accent-ink); border: 1px solid var(--accent); border-radius: var(--radius); padding: 0.05rem 0.4rem; vertical-align: 1px; }
  .pts { text-align: right; font-family: var(--display); font-weight: 600; font-size: 1.05rem; font-variant-numeric: tabular-nums; }
  .bar-track { grid-column: 1 / -1; height: 0.35rem; background: var(--panel); }
  .bar { display: block; height: 100%; background: var(--muted); }
  .result li.won .bar { background: var(--accent); }
  @media (max-width: 720px) {
    .poll-row.pair { grid-template-columns: minmax(0, 1fr); }
    .poll-row.pair .poll + .poll { border-left: 0; padding-left: 0; border-top: var(--rule); }
    .poll-row.pair .poll:first-child { padding-right: 0; }
  }
</style>

<script>
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import PageTitle from '$lib/PageTitle.svelte';
  import AdminNav from '$lib/AdminNav.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { definitionOf } from '$lib/concepts.js';
  import { post } from '$lib/api.js';
  import { driverName, fmtInstant, wallClock } from '$lib/format.js';

  let { data } = $props();
  const polls = $derived(data.polls);
  const seasons = $derived(data.seasons);
  const championships = $derived(data.championships);
  const refresh = () => invalidateAll();
  // Term summaries come from the concept graph (see $lib/concepts.js).
  const define = (slug, fallback) => definitionOf(page.data.terms, slug, fallback);

  class Msg {
    text = $state('');
    kind = $state('');
    set(text, kind = '') { this.text = text; this.kind = kind; }
  }
  const newMsg = new Msg(), listMsg = new Msg();
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const KINDS = [
    { id: 'car-poll', label: 'Car poll' },
    { id: 'track-poll', label: 'Track poll' },
    { id: 'schedule-poll', label: 'Schedule poll' },
  ];
  const kindLabel = (id) => KINDS.find((k) => k.id === id)?.label ?? id;
  const STATUS = { 'not-started': 'Not started', scheduled: 'Scheduled', open: 'Open', waiting: 'Waiting', closed: 'Closed' };

  // ---- New poll -------------------------------------------------------------
  let kind = $state('car-poll');
  let name = $state('');
  let optionsText = $state('');
  // A short note for the poll, shown under it on its page.
  let note = $state('');
  let shortlistOf = $state('');
  let winnerCount = $state(1);
  // Two stages: the first narrows the options to `narrowTo`, the final between them waits to be started.
  let twoStage = $state(false);
  let narrowTo = $state(3);
  let opensAt = $state('');
  let closesAt = $state('');
  let stakeSeason = $state('');
  let stakeTotal = $state(100);
  let championship = $state('');
  let roundCount = $state(null);
  let roundsText = $state('');
  let perRound = $state(false);
  const isSchedule = $derived(kind === 'schedule-poll');
  const wantsTracks = $derived(kind !== 'car-poll');

  // The car and track catalogs (see $lib/server/catalog): the admin picks a
  // poll's options from them instead of typing. A pick adds the option's name
  // to the list below, which stays editable.
  let catalog = $state(null);
  let pickFilter = $state('');
  // Which series the picker lists: those known to be analog (the default), also those nothing is known
  // about, or every series, analog or not. The club races analog cars; the admin decides what is offered.
  let listing = $state('analog');
  const listed = (x) => listing === 'all' || x.analog === true || (listing === 'unconfirmed' && x.analog !== false);
  let renaming = $state(null);
  let newName = $state('');
  let pickMsg = $state('');
  // `catalogState` says why there is nothing to pick from when there is not:
  // the catalogs could not be read, or they are empty (the server could not
  // load the catalog files when it started).
  let catalogState = $state('loading');
  const loadCatalog = async () => {
    catalog = await fetch('/api/admin/catalog').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    catalogState = !catalog ? 'unread' : catalog.series?.length || catalog.tracks?.length ? 'ready' : 'empty';
  };
  $effect(() => { loadCatalog(); });
  const optionLines = $derived(optionsText.split('\n').map((x) => x.trim()).filter(Boolean));
  const isPicked = (label) => optionLines.includes(label);
  const togglePick = (label) => { optionsText = (isPicked(label) ? optionLines.filter((x) => x !== label) : [...optionLines, label]).join('\n'); };
  // One toggle for every series listed (as the search and the analog filter
  // leave them): all picked takes them all out, otherwise the rest go in.
  const allListedPicked = $derived(seriesToPick.length > 0 && seriesToPick.every((s) => isPicked(s.name)));
  const someListedPicked = $derived(seriesToPick.some((s) => isPicked(s.name)));
  function toggleAllListed() {
    const names = seriesToPick.map((s) => s.name);
    optionsText = (allListedPicked ? optionLines.filter((x) => !names.includes(x)) : [...optionLines, ...names.filter((n) => !optionLines.includes(n))]).join('\n');
  }
  const matches = (text) => text.toLowerCase().includes(pickFilter.trim().toLowerCase());
  // A car poll is voted on series, and the club races only analog cars: those are listed unless the admin asks for the rest.
  const seriesToPick = $derived((catalog?.series ?? []).filter((s) => listed(s) && matches(s.name)));
  // A track poll offers layouts, each its own option. There are hundreds, so they are found by typing.
  const layoutsToPick = $derived(pickFilter.trim().length < 2 ? [] : (catalog?.tracks ?? []).flatMap((t) => t.layouts.map((l) => ({ ...l, image: t.image }))).filter((l) => matches(l.label)).slice(0, 40));
  async function saveSeriesName(s) {
    const res = await post(`/api/admin/catalog/series/${encodeURIComponent(s.slug)}`, { name: newName }, 'PATCH');
    if (res.error) { pickMsg = `Error: ${res.error}`; return; }
    if (isPicked(s.name)) optionsText = optionLines.map((x) => (x === s.name ? res.name : x)).join('\n');
    renaming = null; pickMsg = '';
    await loadCatalog();
  }
  // A shortlist of cars can only feed a car poll, and of tracks a track or schedule poll.
  const sources = $derived(polls.filter((p) => (p.kind !== 'car-poll') === wantsTracks));
  const chosen = $derived(championships.find((c) => c.slug === championship) ?? null);
  $effect(() => {
    if (!seasons.some((s) => s.slug === stakeSeason)) stakeSeason = data.stakeSeason ?? seasons[0]?.slug ?? '';
    if (!championships.some((c) => c.slug === championship)) championship = championships[0]?.slug ?? '';
    if (shortlistOf && !sources.some((p) => p.slug === shortlistOf)) shortlistOf = '';
  });
  // The round count follows the chosen championship's schedule until the admin types another.
  let roundCountTyped = $state(false);
  $effect(() => { if (!roundCountTyped) roundCount = chosen?.rounds ?? null; });

  async function createPoll() {
    const body = {
      kind, name: name.trim(), note: note.trim() || undefined, opensAt: opensAt || undefined, closesAt, stakeSeason: stakeSeason || undefined, stakePointsTotal: Number(stakeTotal),
      ...(shortlistOf ? { shortlistOf } : { options: optionsText.split('\n').map((x) => x.trim()).filter(Boolean) }),
      ...(isSchedule ? { championship, rounds: roundsText, roundCount: roundCount === null || roundCount === '' ? undefined : Number(roundCount), perRound }
        : { winnerCount: Number(winnerCount), ...(twoStage ? { narrowTo: Number(narrowTo) } : {}) }),
    };
    newMsg.set('Creating…');
    const res = await post('/api/admin/polls', body);
    if (!res.ok) return newMsg.set(`Error: ${res.error}`, 'err');
    newMsg.set([`Created ${plural(res.polls.length, 'poll')}.`, ...(res.notes ?? [])].join(' '), 'ok');
    name = ''; note = ''; optionsText = ''; roundsText = ''; shortlistOf = '';
    await refresh();
  }

  // ---- Existing polls -------------------------------------------------------
  const windowText = (p) => (p.closesAt ? `${fmtInstant(p.opensAt)} to ${fmtInstant(p.closesAt)}` : 'No window yet');
  const decides = (p) => (p.kind === 'schedule-poll' ? `${p.championship?.name}, round${p.rounds.length === 1 ? '' : 's'} ${p.rounds.join(', ')} of ${p.roundCount}`
    : p.feeds ? `narrows to ${p.winnerCount} for ${p.feeds.name}` : plural(p.winnerCount, 'winner'));
  const winnersText = (p) => (p.result?.winners.length
    ? p.result.winners.map((w) => (w.round != null ? `R${w.round}: ${w.label}` : w.label)).join(', ')
    : p.status === 'closed' ? 'No winner: no stake points were placed' : '-');
  const tallyMax = (p) => Math.max(1, ...p.admin.tally.map((r) => r.points));
  const ballotText = (p, d) => (d.allocations
    ? Object.entries(d.allocations).map(([key, n]) => `${p.options.find((o) => o.key === key)?.label ?? key} ${n}`).join(', ')
    : 'No ballot yet');

  async function act(p, path, method, body, done) {
    listMsg.set('Working…');
    const res = await post(path, body, method);
    if (!res.ok) return listMsg.set(`Error: ${res.error}`, 'err');
    listMsg.set([done(res), ...(res.notes ?? [])].join(' '), 'ok');
    await refresh();
  }
  const api = (p, tail = '') => `/api/admin/polls/${encodeURIComponent(p.slug)}${tail}`;
  // Start a poll that has no window yet (the final stage of a two-stage poll): it opens now and closes when the admin says.
  function startNow(p) {
    const closes = edits[p.slug]?.closesAt;
    if (!closes) return listMsg.set(`Say when ${p.name} closes, then start it.`, 'err');
    return act(p, api(p), 'PATCH', { startNow: true, closesAt: closes }, () => `Started ${p.name}. It is open now.`);
  }
  const closeNow = (p) => confirm(`Close ${p.name} now? No ballot can be saved after this, and its winners stand.`)
    && act(p, api(p), 'PATCH', { closeNow: true }, () => `Closed ${p.name}.`);
  const retake = (p) => act(p, api(p, '/stake-points'), 'POST', null, () => `Took the stake points of ${p.name} again from ${p.stakeSeason.name}'s stake.`);
  // A poll for several rounds elects tracks and not their order: the admin
  // says which round each takes (orders: poll → round → option key).
  let orders = $state({});
  const setRound = (p, round, key) => { orders[p.slug] = { ...(orders[p.slug] ?? {}), [round]: key }; };
  const putOnSchedule = (p) => act(p, api(p, '/schedule'), 'POST', p.rounds.length > 1 ? { rounds: orders[p.slug] ?? {} } : null,
    (res) => `Put on the schedule: ${res.placed.map((x) => `round ${x.round} ${x.track}`).join(', ') || 'nothing'}.`);
  const removePoll = (p) => confirm(`Delete ${p.name} and its ${plural(p.ballots, 'ballot')}? This cannot be undone.`)
    && act(p, api(p, `?confirm=${encodeURIComponent(p.slug)}`), 'DELETE', null, () => `Deleted ${p.name}.`);

  // Editing one poll's name and window. A poll that has not been started has no window to show.
  const picker = (at) => (at ? wallClock(at) : '');
  let edits = $state({});
  $effect(() => {
    edits = Object.fromEntries(polls.map((p) => [p.slug, { name: p.name, note: p.note ?? '', opensAt: picker(p.opensAt), closesAt: picker(p.closesAt), winnerCount: p.winnerCount }]));
  });
  // Only what the admin changed is sent, so a moment is never rounded to the minute by passing through its picker.
  function saveEdit(p) {
    const e = edits[p.slug];
    const patch = {};
    if (e.name.trim() !== p.name) patch.name = e.name;
    if (e.note.trim() !== (p.note ?? '')) patch.note = e.note;
    if (e.opensAt !== picker(p.opensAt)) patch.opensAt = e.opensAt;
    if (e.closesAt !== picker(p.closesAt)) patch.closesAt = e.closesAt;
    if (Number(e.winnerCount) !== p.winnerCount && p.kind !== 'schedule-poll') patch.winnerCount = Number(e.winnerCount);
    if (!Object.keys(patch).length) return listMsg.set('Nothing to save.');
    return act(p, api(p), 'PATCH', patch, () => `Saved ${e.name}.`);
  }
</script>

<svelte:head>
  <title>Polls · Admin · Analog Racing Club</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="topbar">
  <PageTitle inline>Admin</PageTitle>
  <button class="btn sm" type="button" onclick={refresh}>↻ Refresh</button>
</div>
<AdminNav />

<section class="panel">
  <h3>New poll<ConceptTip slug="poll" /></h3>
  <p class="desc">{define('poll', 'A named decision the club puts to its drivers.')} Drivers place their stake points while the poll is open. Times are on the club's clock (Pacific).</p>
  <div class="row">
    <label class="field">Kind
      <select bind:value={kind}>
        {#each KINDS as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
      </select>
    </label>
    <label class="field">Name <input type="text" size="28" placeholder={isSchedule ? 'Winter schedule' : 'Winter car poll'} bind:value={name}></label>
  </div>
  {#if define(kind)}<p class="desc" style="margin-top:0.6rem">{define(kind)}</p>{/if}

  {#if isSchedule}
    <div class="row">
      <label class="field">Championship
        <select bind:value={championship} onchange={() => (roundCountTyped = false)}>
          {#each championships as c (c.slug)}<option value={c.slug}>{c.name} ({plural(c.rounds, 'round')})</option>{/each}
        </select>
      </label>
      <label class="field" title={define('round-count', 'How many rounds the championship specifies')}>Round count <input type="number" min="1" bind:value={roundCount} oninput={() => (roundCountTyped = true)}></label>
      <label class="field" title='The rounds this poll decides, such as "1, 7" or "2-6"'>Rounds being voted on <input type="text" size="10" placeholder="1, 7" bind:value={roundsText}></label>
      <label class="field" title="Each round gets a poll of its own, held at the same time and shown side by side. Without this, one poll fills every round from the top of its tally."><input type="checkbox" bind:checked={perRound}> One poll per round</label>
    </div>
    {#if !championships.length}<p class="desc">No championship exists yet. Create one under Events and championships.</p>{/if}
    <p class="desc" style="margin-top:0.6rem">{perRound
      ? 'Each round is voted on separately, with every driver holding their full stake points in each poll. A track cannot fill two rounds: the round where it holds more points keeps it.'
      : 'One poll fills every round listed: the track with the most stake points takes the earliest round, the next track the next round.'}</p>
  {/if}

  <div class="row" style="margin-top:0.8rem">
    <label class="field" title={define('shortlist')}>Options
      <select bind:value={shortlistOf}>
        <option value="">Listed below</option>
        {#each sources as p (p.slug)}<option value={p.slug}>Shortlist: the winners of {p.name}</option>{/each}
      </select>
    </label>
    {#if !isSchedule}
      <label class="field" title={define('winner-count')}>Winners <input type="number" min="1" bind:value={winnerCount}></label>
      <label class="field" title={define('stage')}><input type="checkbox" bind:checked={twoStage}> Two stages</label>
      {#if twoStage}<label class="field" title="How many options the first stage selects for the final">Stage 1 narrows to <input type="number" min="2" bind:value={narrowTo}></label>{/if}
    {/if}
  </div>
  {#if twoStage && !isSchedule}
    <p class="desc" style="margin-top:0.6rem">Stage 1 uses the window below and selects {narrowTo}. The final between those {narrowTo} is made now but not started: start it from the list below once stage 1 has closed. It starts from zero, and every driver holds their full stake points in it again.</p>
  {/if}
  {#if !shortlistOf}
    {#if catalogState === 'empty'}
      <p class="msg err picker-note" role="status">The car and track catalogs are empty, so there is nothing to pick from. The server loads them when it starts, from <code>catalog/cars.ttl</code> and <code>catalog/tracks.ttl</code>; its log says why if that failed. Until then, type the options below.</p>
    {:else if catalogState === 'unread'}
      <p class="msg err picker-note" role="status">The car and track catalogs could not be read just now. Reload the page to try again, or type the options below.</p>
    {:else if catalog}
      <div class="picker">
        <div class="row">
          <input type="search" placeholder={wantsTracks ? 'Find a track or layout' : 'Find a series'} bind:value={pickFilter}>
          {#if !wantsTracks && seriesToPick.length}<label class="check"><input type="checkbox" checked={allListedPicked} indeterminate={someListedPicked && !allListedPicked} onchange={toggleAllListed}> Select all {seriesToPick.length} listed</label>{/if}
          {#if !wantsTracks}
            <label class="field">List
              <select bind:value={listing}>
                <option value="analog">Analog series</option>
                <option value="unconfirmed">Also those not confirmed analog</option>
                <option value="all">Every series, analog or not</option>
              </select>
            </label>
          {/if}
        </div>
        {#if !wantsTracks}
          <ul class="pick-list">
            {#each seriesToPick as s (s.slug)}
              <li class={{ on: isPicked(s.name) }}>
                <label title={s.basis}>
                  <input type="checkbox" checked={isPicked(s.name)} onchange={() => togglePick(s.name)}>
                  {#if s.cars[0]?.image}<img src={s.cars[0].image} alt="" loading="lazy">{/if}
                  <span><strong>{s.name}</strong>{#if s.analog === false}<em title={s.basis}> · not analog</em>{:else if s.analog !== true}<em title={s.basis}> · not confirmed analog</em>{/if}<br><small>{s.cars.map((c) => c.name).join(', ') || s.sourceName}</small></span>
                </label>
                {#if renaming === s.slug}
                  <span class="rename"><input type="text" maxlength="80" bind:value={newName} aria-label="Name for {s.catalogName}"><button class="btn sm" type="button" onclick={() => saveSeriesName(s)}>Save</button><button class="btn sm" type="button" onclick={() => (renaming = null)}>Cancel</button></span>
                {:else}
                  <button class="btn sm" type="button" title="Give this series the club's own name. The source calls it {s.sourceName}." onclick={() => { renaming = s.slug; newName = s.name; }}>Rename</button>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          {#if pickFilter.trim().length < 2}<p class="desc">Type two letters or more to find a track. Each layout is its own option.</p>{/if}
          <ul class="pick-list">
            {#each layoutsToPick as l (l.iri)}
              <li class={{ on: isPicked(l.label) }}>
                <label>
                  <input type="checkbox" checked={isPicked(l.label)} onchange={() => togglePick(l.label)}>
                  {#if l.image}<img src={l.image} alt="" loading="lazy">{/if}
                  <span><strong>{l.label}</strong><br><small>{[l.type, l.lengthMiles ? `${l.lengthMiles} mi` : null, l.turns ? `${l.turns} turns` : null].filter(Boolean).join(' · ')}</small></span>
                </label>
              </li>
            {/each}
          </ul>
        {/if}
        {#if pickMsg}<p class="msg err">{pickMsg}</p>{/if}
      </div>
    {/if}
    <label class="field intro-field">{wantsTracks ? 'Tracks picked or typed, one per line (track and layout)' : 'Series picked or typed, one per line'}
      <textarea class="intro" rows="6" placeholder={wantsTracks ? 'Lime Rock - Classic\nSebring - Club' : 'Supercars Gen 3\nNASCAR 87'} bind:value={optionsText}></textarea>
    </label>
  {:else}
    <p class="desc" style="margin-top:0.6rem">{define('shortlist')} This poll has no options until that poll closes, so it cannot open before then.</p>
  {/if}

  <div class="row" style="margin-top:0.8rem">
    <label class="field wide" title="Optional. Shown under the poll on its page. Where this makes several polls, each gets it and can be given its own afterwards.">Note
      <input type="text" maxlength="280" bind:value={note} placeholder="A line for the drivers, shown under the poll">
    </label>
  </div>
  <div class="row" style="margin-top:0.8rem">
    <label class="field" title="Leave blank to open now">Opens <input type="datetime-local" bind:value={opensAt}></label>
    <label class="field">{twoStage && !isSchedule ? 'Stage 1 closes' : 'Closes'} <input type="datetime-local" bind:value={closesAt}></label>
    <label class="field" title={define('stake-points')}>Stake points from
      <select bind:value={stakeSeason}>
        {#each seasons as s (s.slug)}<option value={s.slug}>{s.name}</option>{/each}
      </select>
    </label>
    <label class="field" title="How many stake points the drivers share">Total <input type="number" min="1" bind:value={stakeTotal}></label>
    <button class="btn primary" type="button" onclick={createPoll}>Create poll</button>
  </div>
  <p class={['msg', newMsg.kind]}>{newMsg.text}</p>
</section>

<section class="panel">
  <h3>Polls</h3>
  <p class="desc">Newest first. Drivers see a poll's tally as it stands while it is open; here it shows with each driver's ballot.</p>
  {#if !polls.length}
    <p class="empty">No polls yet.</p>
  {:else}
    {#each polls as p (p.slug)}
      {@const e = edits[p.slug]}
      <details class="poll">
        <summary>
          <span class="poll-name">{p.name}</span>
          <span class={['tv-chip', `st-${p.status}`]} title={define('poll-status')}>{STATUS[p.status]}</span>
          <span class="muted">{kindLabel(p.kind)} · {decides(p)} · {plural(p.ballots, 'ballot')} from {plural(p.holders, 'driver')}, {p.placed} of {p.held} stake points placed</span>
        </summary>
        <p class="muted line">{windowText(p)}{p.shortlistOf ? ` · shortlist of ${p.shortlistOf.name}` : ''} · stake points from {p.stakeSeason.name}</p>
        {#if p.status === 'waiting'}<p class="muted line">Its window has opened, but it has no options until {p.shortlistOf?.name} closes.</p>{/if}
        {#if p.status === 'not-started'}<p class="muted line">{p.shortlistOf?.closed ? `${p.shortlistOf.name} has closed, so this poll can be started: give it a closing time and start it.` : `Not started. It can be started once ${p.shortlistOf?.name} has closed.`}</p>{/if}
        {#if p.status === 'closed'}
          <p class="line"><strong>Winners:</strong> {winnersText(p)}</p>
          {#each p.result.passed as x (x.key)}<p class="muted line">{x.label} was passed over: it fills round {x.round} ({x.poll}).</p>{/each}
          {#if p.result.open.length}<p class="muted line">No track won round{p.result.open.length === 1 ? '' : 's'} {p.result.open.join(', ')}.</p>{/if}
        {/if}

        {#if p.options.length}
          <table class="tally">
            <thead><tr><th>Option</th><th class="num" title={define('tally')}>Stake points</th><th class="num">Drivers</th><th class="bar-col"></th></tr></thead>
            <tbody>
              {#each p.admin.tally as r (r.key)}
                <tr>
                  <td>{r.label}</td>
                  <td class="num">{r.points}</td>
                  <td class="num">{r.supporters}</td>
                  <td class="bar-col"><span class="bar" style={`width:${(100 * r.points) / tallyMax(p)}%`}></span></td>
                </tr>
              {/each}
            </tbody>
          </table>
        {/if}
        {#if p.admin.drivers.length}
          <table class="drivers">
            <thead><tr><th>Driver</th><th class="num" title={define('stake-points')}>Holds</th><th class="num">Placed</th><th title={define('ballot')}>Ballot</th></tr></thead>
            <tbody>
              {#each p.admin.drivers as d (d.custId)}
                <tr>
                  <td>{driverName(d.displayName)}</td>
                  <td class="num">{d.points}</td>
                  <td class="num">{d.placed}</td>
                  <td class="muted">{ballotText(p, d)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p class="muted line">No driver holds stake points in this poll.</p>
        {/if}

        {#if e}
          <div class="row edit">
            <label class="field">Name <input type="text" size="24" bind:value={e.name}></label>
            <label class="field wide" title="Shown under the poll on its page. Leave empty for none.">Note <input type="text" maxlength="280" bind:value={e.note}></label>
            <label class="field">Opens <input type="datetime-local" bind:value={e.opensAt}></label>
            <label class="field">Closes <input type="datetime-local" bind:value={e.closesAt}></label>
            {#if p.kind !== 'schedule-poll'}<label class="field">Winners <input type="number" min="1" bind:value={e.winnerCount}></label>{/if}
            <button class="btn sm primary" type="button" onclick={() => saveEdit(p)}>Save</button>
          </div>
        {/if}
        <div class="row">
          {#if p.status === 'not-started'}
            <button class="btn sm primary" type="button" title="Open the poll now; it closes at the time set above" onclick={() => startNow(p)}>Start now</button>
            <button class="btn sm" type="button" title="Take every driver's stake points again from the season's stake as it stands now" onclick={() => retake(p)}>Take stake points again</button>
          {:else if p.status !== 'closed'}
            <button class="btn sm" type="button" onclick={() => closeNow(p)}>Close now</button>
            <button class="btn sm" type="button" title="Take every driver's stake points again from the season's stake as it stands now" onclick={() => retake(p)}>Take stake points again</button>
          {:else if p.kind === 'schedule-poll'}
            {#if p.rounds.length > 1}
              <span class="order">
                <span class="order-say">This poll elected {plural(p.result.winners.length, 'track')}, not their order. Say which round each takes:</span>
                {#each p.rounds as r (r)}
                  <label class="field">Round {r}
                    <select value={orders[p.slug]?.[r] ?? ''} onchange={(e) => setRound(p, r, e.currentTarget.value)}>
                      <option value="">No track</option>
                      {#each p.result.winners as w (w.key)}<option value={w.key}>{w.label}</option>{/each}
                    </select>
                  </label>
                {/each}
              </span>
            {/if}
            <button class="btn sm primary" type="button" title="Make each winning track the planned track of its round" onclick={() => putOnSchedule(p)}>Put winners on the schedule</button>
          {/if}
          <button class="btn sm danger" type="button" onclick={() => removePoll(p)}>Delete</button>
        </div>
      </details>
    {/each}
  {/if}
  <p class={['msg', listMsg.kind]}>{listMsg.text}</p>
</section>

<style>
  .panel input[type="datetime-local"] {
    background: var(--bg); color: var(--text); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 0.45rem 0.6rem; font: inherit; font-size: 0.92rem;
  }
  .poll { border-top: var(--rule); padding: 0.2rem 0 0.9rem; }
  .poll:first-of-type { border-top: 1px solid var(--rule-strong); }
  .poll summary { cursor: pointer; display: flex; align-items: baseline; gap: 0.7rem; flex-wrap: wrap; padding: 0.7rem 0 0.3rem; }
  .poll-name { font-family: var(--display); font-weight: 600; font-size: 1.1rem; text-transform: uppercase; letter-spacing: 0.03em; }
  .poll summary .muted { font-size: 0.88rem; }
  .st-open { color: var(--green); border-color: var(--green); }
  .st-waiting, .st-scheduled, .st-not-started { color: var(--accent-ink); border-color: var(--accent); }
  .line { margin: 0.35rem 0; font-size: 0.92rem; }
  .line strong { font-weight: 600; }
  .tally, .drivers { margin: 0.8rem 0; }
  .bar-col { width: 34%; }
  .bar { display: block; height: 0.55rem; min-width: 1px; background: var(--accent); border-radius: 1px; }
  .edit { margin: 1rem 0 0.8rem; }
  /* The catalog picker above the options box. */
  .picker { display: block; width: 100%; flex: 1 1 100%; margin: 0.8rem 0 0.4rem; }
  /* Why there is nothing to pick from, on a line of its own like the picker. */
  .picker-note { display: block; width: 100%; flex: 1 1 100%; margin: 0.8rem 0 0.4rem; max-width: 62ch; }
  .picker-note code { font-size: 0.95em; }
  /* Which round each elected track takes, on a line of its own above the buttons. */
  .order { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem 1rem; flex: 1 1 100%; }
  .order-say { flex: 1 1 100%; color: var(--muted); font-size: 0.9rem; }
  /* A field that takes the rest of its row: a poll's note. */
  .field.wide { flex: 1 1 24rem; }
  .field.wide input { flex: 1 1 auto; min-width: 12rem; }
  .picker .row { display: flex; flex-wrap: wrap; }
  .picker .row { gap: 1rem; align-items: center; }
  .picker input[type=search] { min-width: 16rem; }
  .picker .check { display: flex; align-items: center; gap: 0.4rem; color: var(--muted); font-size: 0.9rem; }
  .pick-list { list-style: none; width: 100%; padding: 0; margin: 0.6rem 0 0; max-height: 22rem; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius); }
  .pick-list li { display: flex; align-items: center; justify-content: space-between; gap: 0.8rem; padding: 0.4rem 0.7rem; border-top: 1px solid var(--border); }
  .pick-list li:first-child { border-top: 0; }
  .pick-list li.on { background: color-mix(in srgb, var(--accent) 10%, transparent); }
  .pick-list label { display: flex; align-items: center; gap: 0.7rem; flex: 1; cursor: pointer; min-width: 0; }
  .pick-list img { width: 64px; height: 36px; object-fit: cover; border-radius: 2px; flex: none; }
  .pick-list small, .pick-list em { color: var(--muted); font-size: 0.82rem; font-style: normal; }
  .pick-list .rename { display: flex; gap: 0.4rem; align-items: center; }
</style>

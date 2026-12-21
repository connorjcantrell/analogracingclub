<script>
  // One poll, as a board: its options in the order they stand, live while the
  // poll is open, and for a driver who holds stake points the + and - to place
  // them with. Nothing is typed. A click shows at once and is saved a moment
  // later; the board asks its page for the tally again every few seconds, so
  // other drivers' points arrive while it is open (see the poll page).
  //
  // The arithmetic is in $lib/poll-board.js; the rules are the server's.
  import { flip } from 'svelte/animate';
  import { untrack } from 'svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { readJson } from '$lib/api.js';
  import { fmtInstant } from '$lib/format.js';
  import { liveTally, electedNow, matches, timeLeft, placedOf, sameAllocations, clean } from '$lib/poll-board.js';

  let {
    poll,
    signedIn = false, // someone is signed in
    linked = false, // and their account is a driver's
    skew = 0, // the server's clock minus this one's, in ms
    stale = false, // the last ask for the tally failed
    titled = false, // show the poll's name (when the page shows more than one)
    plain = false, // leave out the head and the schedule rule: a component around this board shows them once
    loginHref = '/login',
    refresh = async () => {}, // ask the page for the polls again
    define = () => undefined, // a term's summary from the concept graph
  } = $props();
  const p = $derived(poll);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const KIND = { 'car-poll': 'Car poll', 'track-poll': 'Track poll', 'schedule-poll': 'Schedule poll' };
  const STATUS = { 'not-started': 'Not started', scheduled: 'Scheduled', open: 'Open', waiting: 'Waiting', closed: 'Closed' };

  // ---- The clock --------------------------------------------------------------
  let tick = $state(Date.now());
  const serverNow = $derived(tick + skew);
  const msLeft = $derived(p.closesAt ? new Date(p.closesAt).getTime() - serverNow : null);
  const msToOpen = $derived(p.opensAt ? new Date(p.opensAt).getTime() - serverNow : null);
  // The closing time has passed here and the server's word on it is on its way.
  const ended = $derived(p.status === 'open' && msLeft != null && msLeft <= 0);
  const open = $derived(p.status === 'open' && !ended);
  const closed = $derived(p.status === 'closed');
  const status = $derived(ended ? 'closed' : p.status);
  // There is a tally to show: the poll has opened.
  const counted = $derived(p.standing != null);

  // ---- The driver's ballot ----------------------------------------------------
  // `draft` is what the driver has on the page while it differs from what the
  // server has saved; null once the two agree.
  let draft = $state(null);
  const saved = $derived(p.mine?.allocations ?? {});
  const mine = $derived(draft ?? saved);
  const points = $derived(p.mine?.points ?? 0);
  const placed = $derived(placedOf(mine));
  const left = $derived(Math.max(0, points - placed));
  const canPlace = $derived(open && points > 0);

  // ---- The tally, as it stands --------------------------------------------------
  const ranked = $derived(liveTally(p.options, p.standing, saved, mine));
  const byKey = $derived(new Map(ranked.map((r) => [r.key, r])));
  // How many options win: the winner count, or for a schedule poll the rounds it decides.
  const cut = $derived(p.kind === 'schedule-poll' ? p.rounds.length : p.winnerCount);
  // Who would win if it closed now. In a schedule poll a track counts once, whatever its layout.
  const elected = $derived(electedNow(ranked, cut, p.kind === 'schedule-poll'));
  const winning = $derived(elected.in.size);
  const top = $derived(Math.max(1, ranked[0]?.points ?? 0));
  const anyPictures = $derived(p.options.some((o) => o.image));
  // Cars are listed with their place. Tracks are not: the points say it, and the line shows who is in.
  const numbered = $derived(p.kind === 'car-poll');
  const wonAt = (key) => p.result?.winners.find((w) => w.key === key) ?? null;
  // A poll for several rounds elects that many tracks; which round each takes is decided afterwards.
  const cutText = $derived(p.kind === 'schedule-poll' ? (cut === 1 ? `Takes round ${p.rounds[0]}` : `Top ${cut} get a round`)
    : p.feeds ? `Top ${cut} go through` : cut === 1 ? 'Wins' : `Top ${cut} win`);

  // The rows keep their places while the driver is working in the list, so a
  // row never slides out from under the pointer between two clicks: the
  // position numbers and bars change at once, and the rows move to match a
  // moment after the last click or pointer movement.
  // A finger gives no warning of where it will land next, so a touch screen waits longer.
  const HOLD_MS = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 2000 : 1100;
  let order = $state([]);
  let lastTouch = 0;
  const touch = () => { lastTouch = Date.now(); };
  function settle(force = false) {
    const next = ranked.map((r) => r.key);
    const cur = order;
    const fits = cur.length === next.length && cur.every((k) => byKey.has(k));
    if (fits && next.every((k, i) => k === cur[i])) return;
    if (force || !fits || Date.now() - lastTouch >= HOLD_MS) order = next;
  }
  $effect(() => { ranked; untrack(() => settle(order.length === 0)); });
  const displayed = $derived(order.length === ranked.length && order.every((k) => byKey.has(k)) ? order.map((k) => byKey.get(k)) : ranked);
  // The rows are where the tally has them (they are not, for a moment, while the driver is clicking).
  const settled = $derived(displayed.every((r, i) => r.rank === i + 1));

  // An option that has just gained points and places, or lost both, shows it
  // for a few seconds. The options it passed on the way are not marked: one
  // car moving up would otherwise put an arrow on every row beneath it.
  let moved = $state({});
  let seen = null;
  $effect(() => {
    const now = new Map(ranked.map((r) => [r.key, { rank: r.rank, points: r.points }]));
    untrack(() => {
      if (seen && open) {
        for (const [key, at] of now) {
          const was = seen.get(key);
          if (!was) continue;
          const up = at.rank < was.rank && at.points > was.points, down = at.rank > was.rank && at.points < was.points;
          if (up || down) moved[key] = { by: was.rank - at.rank, until: Date.now() + 6000 };
        }
      }
      seen = now;
    });
  });

  // ---- Finding an option ------------------------------------------------------
  let query = $state('');
  let onlyMine = $state(false);
  const searchable = $derived(p.options.length > 5);
  const filtering = $derived(Boolean(query.trim()) || onlyMine);
  const shown = $derived(displayed.filter((r) => (!query.trim() || matches(r.label, query)) && (!onlyMine || r.mine > 0)));
  const backed = $derived(ranked.filter((r) => r.mine > 0).length);
  const thing = $derived(p.kind === 'car-poll' ? 'car' : 'track');

  // ---- Placing points ---------------------------------------------------------
  let undo = $state(null); // the ballot as it was before Clear
  function put(next) {
    draft = clean(next);
    undo = null;
    touch();
    queueSave();
  }
  function step(key, by) {
    if (!canPlace) return false;
    const n = (mine[key] ?? 0) + by;
    if (n < 0 || (by > 0 && left < by)) return false;
    put({ ...mine, [key]: n });
    return true;
  }
  function clearAll() {
    if (!placed) return;
    const before = { ...mine };
    put({});
    undo = before;
  }
  function restore() { if (undo) put(undo); }

  // Press and hold a + or - to keep going. A tap is one point, on the click, so
  // a finger that lands on a button while scrolling places nothing.
  let hold = null;
  let swallow = false;
  function release() {
    if (!hold) return false;
    clearTimeout(hold.timer);
    clearInterval(hold.every);
    const fired = hold.fired;
    hold = null;
    return fired;
  }
  function press(e, key, by) {
    if (e.button) return;
    release();
    const h = { fired: false, timer: null, every: null };
    h.timer = setTimeout(() => {
      h.fired = true;
      if (!step(key, by)) return;
      h.every = setInterval(() => { if (!step(key, by)) release(); }, 90);
    }, 380);
    hold = h;
  }
  // The click that follows a hold is not one more point.
  function lift() {
    swallow = release();
    if (swallow) setTimeout(() => { swallow = false; }, 80);
  }
  function tap(key, by) {
    if (swallow) { swallow = false; return; }
    step(key, by);
  }

  // ---- Saving -----------------------------------------------------------------
  // Each change is saved by itself, a moment after the last click. One save
  // runs at a time; a change made while one is on its way goes out after it.
  let saving = $state('idle'); // idle | waiting | saving | saved | failed
  let saveError = $state('');
  let saveTimer = null, inFlight = false, again = false;
  function queueSave() {
    saving = 'waiting';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 450);
  }
  async function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (inFlight) { again = true; return; }
    inFlight = true;
    again = false;
    saving = 'saving';
    const sent = { ...mine };
    try {
      const r = await fetch(`/api/polls/${encodeURIComponent(p.slug)}/ballot`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allocations: sent }), keepalive: true });
      if (r.status === 401) { location.href = loginHref; return; }
      const res = await readJson(r);
      if (!res.ok) {
        saving = 'failed';
        saveError = res.error ?? 'the server did not take it';
        await refresh().catch(() => {});
      } else {
        await refresh().catch(() => {});
        // The server has it: once the page has heard so, the draft has done its work.
        if (!again && sameAllocations(mine, sent)) {
          if (sameAllocations(saved, sent)) draft = null;
          saving = 'saved';
        }
      }
    } catch {
      saving = 'failed';
      saveError = 'the connection dropped';
    } finally {
      inFlight = false;
      if (again) flush();
    }
  }

  // ---- Keeping time -----------------------------------------------------------
  let lastAsk = 0;
  $effect(() => {
    const id = setInterval(() => {
      const t = Date.now();
      if (Math.floor(t / 1000) !== Math.floor(tick / 1000)) tick = t;
      settle();
      for (const key of Object.keys(moved)) if (moved[key].until < t) delete moved[key];
      // The clock has run out: ask until the server says the poll has closed.
      if (ended && t - lastAsk > 2000) { lastAsk = t; refresh().catch(() => {}); }
    }, 250);
    // A change still waiting to be saved goes out as the page is left.
    const leave = () => { if (saveTimer) flush(); };
    addEventListener('pagehide', leave);
    return () => { clearInterval(id); removeEventListener('pagehide', leave); release(); };
  });

  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const decides = $derived(p.kind === 'schedule-poll'
    ? `Decides round${p.rounds.length === 1 ? '' : 's'} ${p.rounds.join(', ')} of ${p.roundCount} in ${p.championship?.name}`
    : p.feeds ? `Stage 1: the top ${p.winnerCount} go through to ${p.feeds.name}` : plural(p.winnerCount, 'winner'));
</script>

<article class={['board', { pictured: anyPictures }]} id={p.slug}>
  {#if !plain}
  <div class="head">
    <div class="about">
      {#if titled}<h2 class="name">{p.name}</h2>{/if}
      <p class="facts">
        <span class={['tv-chip', `st-${status}`]} title={define('poll-status')}>{STATUS[status]}</span>
        {#if open}<span class={['live', { stale }]} title={stale ? 'The tally could not be asked for just now. Trying again.' : 'The tally is asked for again every few seconds.'}><i></i>{stale ? 'Reconnecting' : 'Live'}</span>{/if}
        <span>{KIND[p.kind]}. {decides}.</span>
      </p>
      {#if p.shortlistOf}<p class="facts" title={define('shortlist')}>Its options are the winners of {p.shortlistOf.name}.</p>{/if}
    </div>
    <p class="clock">
      {#if open}
        <strong class={{ soon: msLeft < 3600_000 }}>{timeLeft(msLeft)}</strong> <span>left</span>
        <span class="at">Closes {fmtInstant(p.closesAt)}</span>
      {:else if ended}
        <strong>Closing</strong>
        <span class="at">The result is being worked out</span>
      {:else if closed}
        <span class="at">Closed {fmtInstant(p.closesAt)}</span>
      {:else if p.status === 'scheduled'}
        <strong>{timeLeft(msToOpen) ?? 'Now'}</strong> <span>until it opens</span>
        <span class="at">Opens {fmtInstant(p.opensAt)}, closes {fmtInstant(p.closesAt)}</span>
      {:else if p.status === 'not-started'}
        <span class="at">Starts when the admin starts it</span>
      {/if}
    </p>
  </div>
  {/if}

  {#if p.status === 'waiting'}
    <p class="note">This poll opens once {p.shortlistOf?.name} has closed and its winners are known.</p>
  {:else if !p.options.length}
    <p class="note">Its options will be the winners of {p.shortlistOf?.name}, once that poll has closed.</p>
  {:else}
    {#if canPlace}
      <section class="purse" aria-label="Your stake points">
        <div class="purse-main">
          <span class="purse-label">Your stake points<ConceptTip slug="stake-points" /></span>
          <span class="purse-left" aria-live="polite"><strong>{left}</strong> left of {points} <span class="unit">stake points</span></span>
          <span class="gauge" aria-hidden="true">
            {#if points <= 40}
              {#each { length: points } as _, i (i)}<i class={{ lit: i < placed }}></i>{/each}
            {:else}
              <span class="fill" style={`width:${(100 * placed) / points}%`}></span>
            {/if}
          </span>
        </div>
        <div class="purse-side">
          <span class={['save', saving]} role="status">
            {#if saving === 'waiting' || saving === 'saving'}Saving…
            {:else if saving === 'saved'}Saved
            {:else if saving === 'failed'}Not saved: {saveError}. <button type="button" class="again" onclick={flush}>Try again</button>
            {:else if p.mine?.savedAt}<span title={`Your ballot was saved ${fmtInstant(p.mine.savedAt)}`}>Saved</span>
            {:else}Saves as you go{/if}
          </span>
          {#if undo}
            <button type="button" class="btn sm" onclick={restore}>Undo clear</button>
          {:else}
            <button type="button" class="btn sm" onclick={clearAll} disabled={!placed}>Clear</button>
          {/if}
        </div>
      </section>
    {:else if open}
      <p class="note">
        {#if !signedIn}<a class="btn primary sm" href={loginHref}>Sign in to place your stake points</a>
        {:else if !linked}This account is not linked to a driver, so it holds no stake points.
        {:else}You hold no stake points in this poll. They come from {p.stakeSeason.name}'s stake.{/if}
      </p>
    {/if}

    {#if closed && !p.result?.winners.length}<p class="note">No stake points were placed, so this poll has no winner.</p>{/if}

    {#if searchable}
      <div class="tools">
        <label class="search">
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5 14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
          <input type="search" bind:value={query} placeholder={`Find a ${thing}`} aria-label={`Find a ${thing} in this poll`} autocomplete="off" spellcheck="false">
        </label>
        {#if canPlace || backed}
          <button type="button" class={['only', { on: onlyMine }]} aria-pressed={onlyMine} onclick={() => { onlyMine = !onlyMine; }} disabled={!backed && !onlyMine}>Your picks ({backed})</button>
        {/if}
          {#if filtering}<span class="count">{shown.length} of {p.options.length}</span>{/if}
      </div>
    {/if}

    {#if counted}
      <div class={['caps', { pictured: anyPictures }]} aria-hidden="true">
        {#if numbered}<span class="c-pos"></span>{/if}{#if anyPictures}<span class="c-pic"></span>{/if}<span class="c-who">{thing}</span>
        <span class="c-pts">Stake points</span>{#if canPlace}<span class="c-step">Yours</span>{/if}
      </div>
    {/if}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <ol class={['tower', { counted, placing: canPlace, numbered }]} onpointermove={touch} onpointerdown={touch} onkeydown={touch} onfocusin={touch}>
      {#each shown as r (r.key)}
        {@const won = closed ? wonAt(r.key) : null}
        {@const inNow = !closed && counted && elected.in.has(r.key)}
        {@const mv = open ? moved[r.key] : null}
        <li class={{ in: inNow || won, backed: r.mine > 0, cutline: open && !filtering && settled && winning === cut && cut < ranked.length && r.key === elected.last }}
          data-cut={cutText} animate:flip={{ duration: calm ? 0 : 380 }}>
          {#if numbered}
            <span class="pos">
              {#if counted && r.points > 0}<span class="rank">{r.rank}</span>{/if}
              {#if mv}<span class={['mv', mv.by > 0 ? 'up' : 'down']} title={mv.by > 0 ? `Up ${mv.by}` : `Down ${-mv.by}`}>{mv.by > 0 ? '▲' : '▼'}</span>{/if}
            </span>
          {/if}
          {#if anyPictures}<span class="pic">{#if r.image}<img src={r.image} alt="" loading="lazy" decoding="async" width="160" height="90">{/if}</span>{/if}
          <span class="who">
            <span class="label">{r.label}</span>
            {#if won}<span class="tag">{won.round != null ? `Round ${won.round}` : p.feeds ? 'Through' : p.kind === 'schedule-poll' ? 'Elected' : 'Winner'}</span>
            {:else if !closed && elected.passed.has(r.key)}<span class="tag off" title="A track is on a championship's schedule in one layout only. The layout with more stake points keeps it.">Behind {elected.passed.get(r.key)}</span>{/if}
            {#if !canPlace && r.mine > 0}<span class="yours">Yours {r.mine}</span>{/if}
          </span>
          {#if counted}
            <span class="meter" title={`${plural(r.supporters, 'driver')} put points here`}>
              <span class="bar"><span class="others" style={`width:${(100 * (r.points - r.mine)) / top}%`}></span><span class="own" style={`width:${(100 * r.mine) / top}%`}></span></span>
            </span>
            <span class="pts">{r.points}</span>
          {/if}
          {#if canPlace}
            <span class="stepper">
              <button type="button" class="step" aria-label={`Take a stake point from ${r.label}`} disabled={r.mine <= 0}
                onpointerdown={(e) => press(e, r.key, -1)} onpointerup={lift} onpointerleave={release} onpointercancel={release}
                onclick={() => tap(r.key, -1)} oncontextmenu={(e) => e.preventDefault()}>−</button>
              <output class={['n', { zero: !r.mine }]} aria-label={`Your stake points on ${r.label}`}>{r.mine}</output>
              <button type="button" class="step add" aria-label={`Put a stake point on ${r.label}`} disabled={left <= 0}
                title={left <= 0 ? 'No stake points left. Take some back from another option first.' : undefined}
                onpointerdown={(e) => press(e, r.key, 1)} onpointerup={lift} onpointerleave={release} onpointercancel={release}
                onclick={() => tap(r.key, 1)} oncontextmenu={(e) => e.preventDefault()}>+</button>
            </span>
          {/if}
        </li>
      {/each}
    </ol>
    {#if !shown.length}
      <p class="none">
        {#if query.trim()}No {thing} here matches “{query.trim()}”.{:else}You have no stake points on anything yet.{/if}
        <button type="button" class="again" onclick={() => { query = ''; onlyMine = false; }}>Show all {p.options.length}</button>
      </p>
    {/if}

    {#if closed}
      {#each p.result.passed as x (x.key)}
        <p class="note" title={define('no-repeat-rule')}>{x.label} was passed over here:
          {#if x.here}{x.as} is elected, and a track is on the schedule in one layout only.
          {:else if x.round != null}{x.as === x.label ? 'it' : x.as} fills round {x.round} ({x.poll}).
          {:else}{x.as === x.label ? 'it' : x.as} was elected by {x.poll}.{/if}</p>
      {/each}
      {#if p.result.open.length && p.rounds.length > 1}<p class="note">{plural(p.result.open.length, 'round')} of this poll's {p.rounds.length} {p.result.open.length === 1 ? 'has' : 'have'} no track: too few tracks held stake points.</p>
      {:else if p.result.open.length}<p class="note">No track won round {p.result.open.join(', ')}.</p>{/if}
    {/if}
    {#if p.removed?.length}
      <p class="note" title={define('no-repeat-rule')}>Not offered here, as a track is on a championship's schedule once:
        {#each p.removed as x, i (x.key)}{i ? '; ' : ' '}{x.label} ({x.as !== x.label ? `${x.as} ` : ''}{x.round != null ? `has round ${x.round}` : `elected by ${x.poll}`}){/each}.</p>
    {/if}
    {#if counted}
      <p class="foot">
        {p.ballots} of {plural(p.holders, 'driver')} {p.ballots === 1 ? 'has' : 'have'} a ballot in{closed ? '' : ' so far'}. {p.placed} of {p.held} stake points placed.
        {#if open && p.kind === 'schedule-poll' && !plain}<span title={define('no-repeat-rule')}>A track fills one round only: where two polls would place it, that is settled when they close.</span>{/if}
      </p>
    {/if}
  {/if}
</article>

<style>
  .board { container-type: inline-size; display: flex; flex-direction: column; min-width: 0; scroll-margin-top: calc(var(--header-h, 80px) + 1rem); }

  /* ---- Head: what it decides, and the clock ---- */
  .head { display: flex; align-items: flex-end; justify-content: space-between; gap: 0.8rem 2rem; flex-wrap: wrap; }
  .about { min-width: 0; }
  .name { font-size: 1.45rem; font-weight: 600; letter-spacing: 0.02em; color: var(--text); margin: 0 0 0.5rem; }
  .facts { display: flex; align-items: baseline; gap: 0.4rem 0.7rem; flex-wrap: wrap; margin: 0; color: var(--muted); font-size: 0.95rem; }
  .facts + .facts { margin-top: 0.35rem; }
  .st-open { color: var(--green); border-color: var(--green); }
  .st-waiting, .st-scheduled, .st-not-started { color: var(--accent-ink); border-color: var(--accent); }
  .clock { margin: 0; text-align: right; color: var(--muted); font-size: 0.9rem; line-height: 1.3; }
  .clock strong { font-family: var(--display); font-weight: 600; font-size: 1.9rem; letter-spacing: 0.02em; color: var(--text); font-variant-numeric: tabular-nums; line-height: 1; }
  .clock strong.soon { color: var(--accent-ink); }
  .clock .at { display: block; margin-top: 0.15rem; }

  .note { margin: 1.1rem 0 0; font-size: 0.95rem; color: var(--muted); }
  .foot { order: 6; margin: 0.9rem 0 0; color: var(--muted); font-size: 0.9rem; }

  /* ---- The driver's stake points: what is left, and Clear ---- */
  .purse {
    position: sticky; top: calc(var(--header-h, 80px) + 0.6rem); z-index: 4;
    display: flex; align-items: center; justify-content: space-between; gap: 0.7rem 1.5rem; flex-wrap: wrap;
    margin-top: 1.2rem; padding: 0.75rem 1rem; background: var(--panel); border: 1px solid var(--border); border-left: 3px solid var(--accent);
    box-shadow: var(--shadow);
  }
  .purse-main { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: 0.3rem 1rem; min-width: 0; flex: 1 1 16rem; }
  .purse-label { font-family: var(--display); font-size: 0.8rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); }
  .purse-left { color: var(--muted); font-size: 0.95rem; white-space: nowrap; }
  .unit { display: none; }
  .purse-left strong { font-family: var(--display); font-weight: 600; font-size: 1.7rem; line-height: 1; color: var(--accent-ink); font-variant-numeric: tabular-nums; margin-right: 0.15rem; }
  /* One block for each stake point, lit once it is placed. */
  .gauge { grid-column: 1 / -1; display: flex; gap: 2px; height: 0.5rem; background: transparent; max-width: 26rem; }
  .gauge i { flex: 1 1 0; min-width: 2px; max-width: 0.7rem; background: var(--lane-strong); transition: background-color 0.15s; }
  .gauge i.lit { background: var(--accent); }
  .gauge .fill { display: block; height: 100%; background: var(--accent); transition: width 0.2s; }
  .gauge:has(.fill) { background: var(--lane-strong); }
  .purse-side { display: flex; align-items: center; gap: 0.9rem; margin-left: auto; }
  .save { color: var(--muted); font-size: 0.88rem; text-align: right; }
  .save.saved { color: var(--green); }
  .save.failed { color: var(--red); }
  .again { background: none; border: 0; padding: 0; font: inherit; color: var(--accent-ink); text-decoration: underline; cursor: pointer; }
  .purse .btn:disabled { opacity: 0.4; cursor: default; }

  /* ---- Search, and the live mark ---- */
  .tools { display: flex; align-items: center; gap: 0.6rem 0.8rem; flex-wrap: wrap; margin-top: 1.1rem; min-height: 2.5rem; }
  .search { position: relative; flex: 1 1 13rem; max-width: 22rem; }
  .search svg { position: absolute; left: 0.75rem; top: 50%; translate: 0 -50%; color: var(--muted); pointer-events: none; }
  .search input {
    width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 0.55rem 0.7rem 0.55rem 2.2rem; font: inherit; font-size: 0.95rem;
  }
  .search input::placeholder { color: var(--muted); }
  .search input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .only {
    background: transparent; color: var(--muted); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.5rem 0.8rem;
    font-family: var(--display); font-size: 0.85rem; letter-spacing: 0.1em; text-transform: uppercase; cursor: pointer;
  }
  .only:hover:not(:disabled) { border-color: var(--text); color: var(--text); }
  .only.on { color: var(--on-accent); background: var(--accent); border-color: var(--accent); }
  .only:disabled { opacity: 0.4; cursor: default; }
  .count { color: var(--muted); font-size: 0.88rem; font-variant-numeric: tabular-nums; }
  .live { display: inline-flex; align-items: center; gap: 0.45rem; font-family: var(--display); font-size: 0.8rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--green); }
  .live i { width: 0.5rem; height: 0.5rem; border-radius: 50%; background: currentColor; animation: beat 1.8s ease-in-out infinite; }
  .live.stale { color: var(--muted); }
  .live.stale i { animation: none; }
  @keyframes beat { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }

  /* ---- The tower: the options in the order they stand ---- */
  /* What the two columns of numbers are, laid out as a row is. */
  .caps { display: flex; align-items: baseline; gap: 0.9rem; margin-top: 1.1rem; font-family: var(--display); font-size: 0.72rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }
  .c-pos { flex: 0 0 2.3rem; }
  .c-pic { flex: 0 0 4.6rem; }
  .c-who { flex: 1.2 1 9rem; }
  .c-pts { flex: 1 1 9.5rem; text-align: right; }
  .c-step { flex: 0 0 7.6rem; margin-left: 0.3rem; text-align: center; }
  .tower { list-style: none; margin: 0.5rem 0 0; padding: 0; border-top: var(--rule); }
  .tower li {
    position: relative; display: flex; align-items: center; gap: 0.9rem; min-height: 3.6rem; padding: 0.45rem 0;
    border-bottom: var(--rule); background: var(--bg);
  }
  .pos { flex: 0 0 2.3rem; display: flex; flex-direction: column; align-items: center; line-height: 1; }
  .rank { font-family: var(--display); font-weight: 600; font-size: 1.35rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .tower:not(.counted) .pos { display: none; }
  li.in .rank { color: var(--accent-ink); }
  .mv { font-size: 0.6rem; margin-top: 0.2rem; }
  .mv.up { color: var(--green); }
  .mv.down { color: var(--red); }
  .pic { flex: 0 0 4.6rem; aspect-ratio: 16 / 9; background: var(--lane); border-radius: var(--radius); overflow: hidden; }
  .pic img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .who { flex: 1.2 1 9rem; min-width: 0; display: flex; align-items: baseline; gap: 0.3rem 0.6rem; flex-wrap: wrap; }
  .label { color: var(--text); font-weight: 500; overflow-wrap: anywhere; }
  li.in .label { font-weight: 600; }
  .tower.counted li:not(.in) .label { color: color-mix(in srgb, var(--text) 82%, var(--muted)); }
  .tag { font-family: var(--display); font-size: 0.72rem; font-weight: 500; letter-spacing: 0.12em; text-transform: uppercase; color: var(--accent-ink); border: 1px solid var(--accent); border-radius: var(--radius); padding: 0.05rem 0.4rem; white-space: nowrap; }
  /* Another layout of the same track is ahead of this one, so it would not be elected. */
  .tag.off { color: var(--muted); border-color: var(--rule-strong); border-style: dashed; }
  .yours { color: var(--accent-ink); font-size: 0.85rem; white-space: nowrap; }
  .meter { flex: 1 1 6rem; min-width: 3rem; }
  .bar { display: flex; height: 0.5rem; background: var(--lane); }
  .bar span { display: block; height: 100%; transition: width 0.28s ease; }
  .others { background: var(--lane-strong); }
  li.in .others { background: color-mix(in srgb, var(--text) 60%, transparent); }
  .own { background: var(--accent); }
  .pts { flex: 0 0 2.6rem; text-align: right; font-family: var(--display); font-weight: 600; font-size: 1.3rem; font-variant-numeric: tabular-nums; color: var(--muted); }
  li.in .pts { color: var(--text); }

  /* Where the winners end. The label sits on the line. */
  li.cutline { border-bottom: 1px dashed var(--accent); z-index: 1; margin-bottom: 0.75rem; }
  li.cutline::after {
    content: attr(data-cut); position: absolute; left: 0; bottom: -0.62em; padding-right: 0.7rem; background: var(--bg);
    font-family: var(--display); font-size: 0.7rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--accent-ink); line-height: 1.2;
  }

  /* + and -, with the driver's points on this option between them. */
  .stepper { flex: none; display: inline-flex; align-items: center; margin-left: 0.3rem; }
  .step {
    width: 2.5rem; height: 2.5rem; display: grid; place-items: center; background: transparent; color: var(--text);
    border: 1px solid var(--rule-strong); border-radius: var(--radius); font-family: var(--display); font-size: 1.5rem; line-height: 1; cursor: pointer;
    touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    transition: border-color 0.12s, background-color 0.12s, color 0.12s;
  }
  .step.add { color: var(--accent-ink); }
  .step:hover:not(:disabled) { border-color: var(--accent); }
  .step:active:not(:disabled) { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
  .step:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .step:disabled { opacity: 0.28; cursor: default; }
  .n { width: 2.6rem; text-align: center; font-family: var(--display); font-weight: 600; font-size: 1.35rem; font-variant-numeric: tabular-nums; color: var(--accent-ink); }
  .n.zero { color: var(--muted); font-weight: 500; }
  @media (pointer: coarse) { .step { width: 2.75rem; height: 2.75rem; } }

  .none { margin: 1rem 0 0; color: var(--muted); }

  /* ---- A narrow board: a phone, or one of two boards side by side ---- */
  @container (max-width: 600px) {
    .clock { text-align: left; }
    .caps { display: none; }
    .tower { margin-top: 0.9rem; }
    .pic { display: none; }
    .tower li {
      display: grid; grid-template-columns: 1.9rem minmax(0, 1fr) auto auto; column-gap: 0.7rem; row-gap: 0.3rem;
      grid-template-areas: "pos who who step" "pos meter pts step"; padding: 0.6rem 0;
    }
    .tower:not(.counted) li { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "who step"; }
    .tower.counted:not(.placing) li { grid-template-columns: 1.9rem minmax(0, 1fr) auto; grid-template-areas: "pos who who" "pos meter pts"; }
    /* With no place numbers (track polls) the name starts the row. */
    .tower.counted:not(.numbered) li { grid-template-columns: minmax(0, 1fr) auto auto; grid-template-areas: "who who step" "meter pts step"; }
    .tower.counted:not(.numbered):not(.placing) li { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "who who" "meter pts"; }
    .pos { grid-area: pos; align-self: start; padding-top: 0.1rem; }
    .rank { font-size: 1.2rem; }
    .who { grid-area: who; }
    .meter { grid-area: meter; align-self: center; }
    .pts { grid-area: pts; font-size: 1.05rem; flex: none; min-width: 1.6rem; }
    .stepper { grid-area: step; margin-left: 0; }
    .n { width: 2.1rem; }
    /* The points left stay within reach of the thumb: at the foot of the screen. */
    .purse { order: 5; top: auto; bottom: 0.6rem; margin-top: 0.9rem; padding: 0.6rem 0.8rem; flex-wrap: nowrap; gap: 0.8rem; }
    .purse-main { flex: 1 1 auto; }
    .purse-label { display: none; }
    .purse-left { grid-column: 1 / -1; }
    .unit { display: inline; }
    .purse-side { gap: 0.7rem; flex-direction: column-reverse; align-items: flex-end; gap: 0.3rem; }
  }

  @media (prefers-reduced-motion: reduce) {
    .live i { animation: none; }
    .bar span, .gauge i, .gauge .fill, .step { transition: none; }
  }
</style>

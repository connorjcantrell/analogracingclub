<script>
  import { untrack } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import PageTitle from '$lib/PageTitle.svelte';
  import AdminNav from '$lib/AdminNav.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { definitionOf } from '$lib/concepts.js';
  import { post, readJson } from '$lib/api.js';
  import { fmtDate, trackName, wallClock } from '$lib/format.js';
  import { seasonAt } from '$lib/seasons.js';

  let { data } = $props();
  const seasons = $derived(data.seasons);
  const championships = $derived(data.championships);
  const events = $derived(data.events);
  const formats = $derived(data.formats);
  const refresh = () => invalidateAll();
  // Term summaries come from the concept graph (see $lib/concepts.js).
  const define = (slug, fallback) => definitionOf(page.data.terms, slug, fallback);
  const WHAT_CONCEPT = { round: 'championship-round', single: 'single-session', special: 'special-event' };

  // Status line under each panel.
  class Msg {
    text = $state('');
    kind = $state('');
    set(text, kind = '') { this.text = text; this.kind = kind; }
  }
  const uploadMsg = new Msg(), eventMsg = new Msg(), seasonMsg = new Msg(), newMsg = new Msg(), editMsg = new Msg(), schedMsg = new Msg();

  const formatLabel = (id) => formats.find((f) => f.id === id)?.label ?? id ?? '-';
  const seasonName = (slug) => seasons.find((x) => x.slug === slug)?.name ?? slug;
  const championshipName = (slug) => championships.find((c) => c.slug === slug)?.name ?? slug;
  // An instant as the club-calendar day a date input shows.
  const dayOf = (at) => (at ? wallClock(at).slice(0, 10) : '');
  const statusOf = (c) => `${c.roundsUploaded} of ${c.roundsSpecified} rounds uploaded${c.complete ? ': complete' : ''}`;

  // ---- Upload ---------------------------------------------------------------
  // What the event is: a championship round, a single session or a special event.
  let fileInput = $state(null);
  let what = $state('round');
  let roundChampionship = $state('');
  let roundNumber = $state(1);
  // Once the admin has typed a round, fresh data must not put the default back over it.
  let roundTyped = $state(false);
  let eventName = $state('');
  let eventFormat = $state('');
  let countStake = $state(true);
  const seasonToday = $derived(seasonAt(seasons, new Date()));
  const uploadedRounds = (slug) => events.filter((e) => e.seriesSlug === slug).map((e) => e.round);
  // Keep the choices valid as the lists change, and default the round to the
  // first one of the chosen championship that has no event yet.
  $effect(() => {
    if (!championships.some((c) => c.slug === roundChampionship)) roundChampionship = championships.find((c) => !c.complete)?.slug ?? championships[0]?.slug ?? '';
    if (!formats.some((f) => f.id === eventFormat)) eventFormat = formats[0]?.id ?? '';
  });
  $effect(() => {
    const c = championships.find((x) => x.slug === roundChampionship);
    if (!c) return;
    const done = uploadedRounds(c.slug);
    const next = c.schedule.find((r) => !done.includes(r.round))?.round ?? c.schedule.at(-1)?.round ?? 1;
    if (!untrack(() => roundTyped)) roundNumber = next;
  });

  async function upload() {
    const file = fileInput?.files?.[0];
    if (!file) return uploadMsg.set('Choose an event file first.', 'err');
    const q = new URLSearchParams();
    if (what === 'round') {
      if (!roundChampionship) return uploadMsg.set('Create a championship first, or upload a single session.', 'err');
      q.set('championship', roundChampionship);
      q.set('round', String(roundNumber));
    } else {
      q.set(what, '1');
      if (eventName.trim()) q.set('name', eventName.trim());
      q.set('format', eventFormat);
    }
    if (!countStake) q.set('stake', '0');
    uploadMsg.set('Uploading…');
    const r = await fetch(`/api/admin/upload?${q}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: file });
    if (r.status === 401) { location.href = '/login?returnTo=%2Fadmin'; return; }
    const res = await readJson(r);
    if (!res.ok) return uploadMsg.set(`Error: ${res.error}`, 'err');
    const stake = res.stakeSeason ? `Counts toward ${seasonName(res.stakeSeason)} stake.` : res.season ? 'Left out of stake.' : 'No season covers its date, so it counts toward no stake.';
    uploadMsg.set([`Uploaded event ${res.eventId}: ${res.track}, ${res.drivers} drivers, ${res.results} classified results. ${stake}`, ...(res.notes ?? [])].join(' '), 'ok');
    fileInput.value = '';
    eventName = '';
    roundTyped = false;
    await refresh();
  }

  // ---- Events ---------------------------------------------------------------
  const trackOf = (e) => trackName(e) || '-';
  const sessionsOf = (e) => e.simsessions.map((s) => s.name).join(', ');
  const kindOf = (e) => (e.seriesSlug ? championshipName(e.seriesSlug) : e.eventType === 'special-qual-race' ? 'Special event' : 'Single session');
  const formatOf = (e) => e.formatLabel ?? '-';
  async function removeEvent(e) {
    if (!confirm(`Remove event ${e._id} (${trackOf(e)}) from the graph? Its stored file is kept, so it can be uploaded again.`)) return;
    const res = await post(`/api/admin/events/${encodeURIComponent(e._id)}`, null, 'DELETE');
    if (!res.ok) return eventMsg.set(`Error: ${res.error}`, 'err');
    eventMsg.set(`Removed event ${e._id}.`, 'ok');
    await refresh();
  }
  async function reprocess() {
    eventMsg.set('Processing…');
    const res = await post('/api/admin/reprocess');
    if (!res.ok) return eventMsg.set(`Error: ${res.error}`, 'err');
    eventMsg.set(`Processed ${res.processed} event${res.processed === 1 ? '' : 's'} again.`, 'ok');
    await refresh();
  }

  // ---- Seasons --------------------------------------------------------------
  let seasonEdits = $state({});
  $effect(() => {
    seasonEdits = Object.fromEntries(seasons.map((x) => [x.slug, { name: x.name, startsAt: dayOf(x.startsAt), endsAt: dayOf(x.endsAt) }]));
  });
  let newSeasonName = $state(''), newSeasonStart = $state(''), newSeasonEnd = $state('');
  const seasonChampionship = (slug) => championships.find((c) => c.season === slug)?.name ?? null;
  const seasonEvents = (slug) => events.filter((e) => seasonAt(seasons, e.startTime ?? NaN)?.slug === slug).length;
  async function createSeason() {
    const res = await post('/api/admin/seasons', { name: newSeasonName, startsAt: newSeasonStart, endsAt: newSeasonEnd });
    if (!res.ok) return seasonMsg.set(`Error: ${res.error}`, 'err');
    seasonMsg.set(`Created ${newSeasonName}. Every stored event was processed again.`, 'ok');
    newSeasonName = ''; newSeasonStart = ''; newSeasonEnd = '';
    await refresh();
  }
  async function saveSeason(slug) {
    const res = await post(`/api/admin/seasons/${encodeURIComponent(slug)}`, seasonEdits[slug], 'PATCH');
    if (!res.ok) return seasonMsg.set(`Error: ${res.error}`, 'err');
    seasonMsg.set('Saved. Every stored event was processed again.', 'ok');
    await refresh();
  }
  async function deleteSeason(slug) {
    if (!confirm(`Delete the season ${seasonName(slug)}? Its events stay, and count toward no season's stake until another season covers their dates.`)) return;
    const res = await post(`/api/admin/seasons/${encodeURIComponent(slug)}`, null, 'DELETE');
    if (!res.ok) return seasonMsg.set(`Error: ${res.error}`, 'err');
    seasonMsg.set('Deleted.', 'ok');
    await refresh();
  }

  // ---- Championships --------------------------------------------------------
  let newSlug = $state(''), newName = $state(''), newSeason = $state(''), newFormat = $state(''), newRounds = $state(8), newDrop = $state(0);
  $effect(() => { if (!formats.some((f) => f.id === newFormat)) newFormat = formats[0]?.id ?? ''; });
  const newFormatDesc = $derived(formats.find((f) => f.id === newFormat)?.description ?? '');
  async function createChampionship() {
    const res = await post('/api/admin/championships', { slug: newSlug.trim(), name: newName.trim(), season: newSeason || null, pointsFormat: newFormat, droppedRounds: Number(newDrop), rounds: Number(newRounds) });
    if (!res.ok) return newMsg.set(`Error: ${res.error}`, 'err');
    newMsg.set(`Created ${newName}.`, 'ok');
    editSlug = res.slug;
    newSlug = ''; newName = '';
    await refresh();
  }

  let editSlug = $state('');
  let editName = $state(''), editSeason = $state(''), editFormat = $state(''), editDrop = $state(0);
  let sched = $state([]);
  const editing = $derived(championships.find((c) => c.slug === editSlug) ?? null);
  // Load the chosen championship into the form whenever the choice or the data changes.
  $effect(() => {
    if (!championships.some((c) => c.slug === editSlug)) editSlug = championships[0]?.slug ?? '';
    const c = championships.find((x) => x.slug === editSlug);
    if (!c) return;
    editName = c.name; editSeason = c.season ?? ''; editFormat = c.format ?? ''; editDrop = c.dropCount;
    sched = c.schedule.map((r) => ({ round: r.round, track: r.track ?? '', date: r.date ?? '', doublePoints: r.multiplier > 1 }));
  });
  async function saveChampionship() {
    const res = await post(`/api/admin/championships/${encodeURIComponent(editSlug)}`, { name: editName, season: editSeason || null, pointsFormat: editFormat, droppedRounds: Number(editDrop) }, 'PATCH');
    if (!res.ok) return editMsg.set(`Error: ${res.error}`, 'err');
    editMsg.set('Saved.', 'ok');
    await refresh();
  }
  async function saveSchedule() {
    const res = await post(`/api/admin/championships/${encodeURIComponent(editSlug)}`, { schedule: sched.map((r) => ({ track: r.track, date: r.date, doublePoints: r.doublePoints })) }, 'PATCH');
    if (!res.ok) return schedMsg.set(`Error: ${res.error}`, 'err');
    schedMsg.set(`Saved. The championship now specifies ${sched.length} round${sched.length === 1 ? '' : 's'}.`, 'ok');
    await refresh();
  }
  async function deleteChampionship() {
    const typed = prompt(`Delete ${editName}, its schedule and its rounds' events? The stored files are kept. Type its slug (${editSlug}) to confirm.`);
    if (typed !== editSlug) return;
    const res = await post(`/api/admin/championships/${encodeURIComponent(editSlug)}?confirm=${encodeURIComponent(editSlug)}`, null, 'DELETE');
    if (!res.ok) return editMsg.set(`Error: ${res.error}`, 'err');
    editMsg.set(`Deleted, with ${res.events} event${res.events === 1 ? '' : 's'}.`, 'ok');
    await refresh();
  }
</script>

<svelte:head>
  <title>Admin · Analog Racing Club</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="topbar">
  <PageTitle inline>Admin</PageTitle>
  <button class="btn sm" type="button" onclick={refresh}>↻ Refresh</button>
</div>
<AdminNav />

<section class="panel">
  <h3>Upload event</h3>
  <p class="desc">Choose an iRacing event file, then say what the event is. The file is kept unchanged, and uploading the same event again replaces it.</p>
  <div class="row" style="margin-bottom:0.8rem">
    <input type="file" accept="application/json,.json" bind:this={fileInput}>
    <label class="field">This event is a
      <select bind:value={what}>
        <option value="round">championship round</option>
        <option value="single">single session</option>
        <option value="special">special event</option>
      </select>
    </label>
  </div>
  {#if define(WHAT_CONCEPT[what])}<p class="desc">{define(WHAT_CONCEPT[what])}</p>{/if}
  {#if what === 'round'}
    <div class="row">
      <label class="field">Championship
        <select bind:value={roundChampionship} onchange={() => (roundTyped = false)}>
          {#each championships as c (c.slug)}<option value={c.slug}>{c.name} ({statusOf(c)})</option>{/each}
        </select>
      </label>
      <label class="field">Round <input type="number" min="1" bind:value={roundNumber} oninput={() => (roundTyped = true)}></label>
    </div>
    {#if !championships.length}<p class="desc">No championship exists yet. Create one below.</p>{/if}
  {:else}
    <div class="row">
      <label class="field">Event name <input type="text" placeholder="Defaults to the track" size="22" bind:value={eventName}></label>
      <label class="field" title={define('points-format')}>Points format
        <select bind:value={eventFormat}>
          {#each formats as f (f.id)}<option value={f.id}>{f.label}</option>{/each}
        </select>
      </label>
    </div>
  {/if}
  <div class="row" style="margin-top:0.8rem">
    <label class="field" title={define('stake-exclusion')}><input type="checkbox" bind:checked={countStake}> Counts toward stake</label>
    <span class="muted">
      {#if !countStake}Left out of stake. A championship round still counts for the standings.
      {:else if !seasons.length}No season exists yet. Create one below, or the event counts toward no stake.
      {:else if seasonToday}Counts toward the season its start time falls in. Today that is {seasonToday.name}.
      {:else}Counts toward the season its start time falls in. No season covers today.{/if}
    </span>
  </div>
  <div class="row" style="margin-top:0.8rem">
    <button class="btn primary" type="button" onclick={upload}>Upload</button>
  </div>
  <p class={['msg', uploadMsg.kind]}>{uploadMsg.text}</p>
</section>

<section class="panel">
  <h3>Events</h3>
  <p class="desc">Every uploaded event, newest first. The download is the original file from the file store.</p>
  {#if !events.length}
    <p class="empty">No events uploaded yet.</p>
  {:else}
    <table>
      <thead><tr><th>Event</th><th>Round</th><th>Track</th><th>Date</th><th>Sessions</th><th>Points format</th><th>Stake</th><th></th></tr></thead>
      <tbody>
        {#each events as e (e._id)}
          <tr>
            <td>{#if e.seriesSlug}{kindOf(e)}{:else}<span class="muted">{e.title || kindOf(e)}</span>{/if}</td>
            <td class="pos">{e.round == null ? '-' : e.round}</td>
            <td><a class="link" href={`/results/${encodeURIComponent(e._id)}`}>{trackOf(e)}</a></td>
            <td>{fmtDate(e.startTime)}</td>
            <td class="muted">{sessionsOf(e)}</td>
            <td class="muted">{formatOf(e)}</td>
            <td class="muted" title="The season whose stake this event's points count toward">{e.stakeExcluded ? 'left out' : e.stakeSeason ? seasonName(e.stakeSeason) : 'no season'}</td>
            <td>
              <div class="row">
                <a class="btn sm" href={`/api/admin/events/${encodeURIComponent(e._id)}/download`}>↓ File</a>
                <button class="btn sm danger" type="button" onclick={() => removeEvent(e)}>Remove</button>
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="row" style="margin-top:0.8rem">
      <button class="btn" type="button" title="Apply the club's rules to every stored event again. Nothing is uploaded or lifted again." onclick={reprocess}>Process every event again</button>
    </div>
  {/if}
  <p class={['msg', eventMsg.kind]}>{eventMsg.text}</p>
</section>

<section class="panel">
  <h3>Seasons<ConceptTip slug="season" /></h3>
  <p class="desc">A season is a window of time: a start date and, optionally, an end. Without an end it runs until the next season starts, so one season is current at a time. Every event belongs to the season its start time falls in, and its points count toward that season's stake. A season holds one championship.</p>
  {#if seasons.length}
    <table>
      <thead><tr><th>Name</th><th>Starts</th><th>Ends</th><th>Championship</th><th>Events</th><th></th></tr></thead>
      <tbody>
        {#each seasons as x (x.slug)}
          {@const e = seasonEdits[x.slug]}
          {#if e}
            <tr>
              <td><input type="text" size="14" bind:value={e.name}></td>
              <td><input type="date" bind:value={e.startsAt}></td>
              <td><input type="date" bind:value={e.endsAt} title="Leave blank to run until the next season starts"></td>
              <td class="muted">{seasonChampionship(x.slug) || '-'}</td>
              <td class="num">{seasonEvents(x.slug)}</td>
              <td>
                <div class="row">
                  <button class="btn sm primary" type="button" onclick={() => saveSeason(x.slug)}>Save</button>
                  <button class="btn sm danger" type="button" onclick={() => deleteSeason(x.slug)}>Delete</button>
                </div>
              </td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="empty">No seasons yet. Until one exists, no event counts toward stake.</p>
  {/if}
  <h4>New season</h4>
  <div class="row">
    <label class="field">Name <input type="text" placeholder="Fall 2026" size="14" bind:value={newSeasonName}></label>
    <label class="field">Starts <input type="date" bind:value={newSeasonStart}></label>
    <label class="field" title="Optional. Blank runs until the next season starts">Ends <input type="date" bind:value={newSeasonEnd}></label>
    <button class="btn primary" type="button" onclick={createSeason}>Create</button>
  </div>
  <p class={['msg', seasonMsg.kind]}>{seasonMsg.text}</p>
</section>

<section class="panel">
  <h3>Championships<ConceptTip slug="championship" /></h3>
  <p class="desc">A championship is a season's one scored competition. Its rounds all follow one points format, and it specifies how many rounds it has. Its status is worked out from the rounds uploaded: it is complete when every round it specifies has an event.</p>
  {#if !championships.length}
    <p class="empty">No championship yet. Create one below.</p>
  {:else}
    <table>
      <thead><tr><th>Name</th><th>Season</th><th title={define('championship-status')}>Status</th><th title={define('points-format')}>Points format</th><th title={define('dropped-round')}>Dropped rounds</th><th>Slug</th></tr></thead>
      <tbody>
        {#each championships as c (c.slug)}
          <tr>
            <td>{c.name}</td>
            <td class="muted">{c.season ? seasonName(c.season) : '-'}</td>
            <td>{statusOf(c)}</td>
            <td class="muted">{formatLabel(c.format)}</td>
            <td class="num">{c.dropCount}</td>
            <td class="muted">{c.slug}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}

  <h4>New championship</h4>
  <div class="row">
    <label class="field">Season
      <select bind:value={newSeason}>
        <option value="">None</option>
        {#each seasons as x (x.slug)}<option value={x.slug}>{x.name}</option>{/each}
      </select>
    </label>
    <label class="field">Slug <input type="text" placeholder="fall-2026" size="14" bind:value={newSlug}></label>
    <label class="field">Name <input type="text" placeholder="Fall 2026" size="22" bind:value={newName}></label>
    <label class="field" title="How many rounds the championship specifies">Rounds <input type="number" min="1" bind:value={newRounds}></label>
    <label class="field" title={define('dropped-round', "How many of each driver's lowest-scoring rounds are left out of their total")}>Dropped rounds <input type="number" min="0" bind:value={newDrop}></label>
    <label class="field">Points format
      <select bind:value={newFormat}>
        {#each formats as f (f.id)}<option value={f.id}>{f.label}</option>{/each}
      </select>
    </label>
    <button class="btn primary" type="button" onclick={createChampionship}>Create</button>
  </div>
  <p class="desc" style="margin-top:0.5rem">{newFormatDesc}</p>
  <p class={['msg', newMsg.kind]}>{newMsg.text}</p>
</section>

{#if editing}
  <section class="panel">
    <h3>Edit championship</h3>
    <div class="row">
      <label class="field">Championship
        <select bind:value={editSlug}>
          {#each championships as c (c.slug)}<option value={c.slug}>{c.name}</option>{/each}
        </select>
      </label>
      <label class="field">Name <input type="text" size="18" bind:value={editName}></label>
      <label class="field">Season
        <select bind:value={editSeason}>
          <option value="">None</option>
          {#each seasons as x (x.slug)}<option value={x.slug}>{x.name}</option>{/each}
        </select>
      </label>
      <label class="field" title="Changing the format processes every stored event again">Points format
        <select bind:value={editFormat}>
          {#each formats as f (f.id)}<option value={f.id}>{f.label}</option>{/each}
        </select>
      </label>
      <label class="field" title={define('dropped-round', "How many of each driver's lowest-scoring rounds are left out of their total")}>Dropped rounds <input type="number" min="0" bind:value={editDrop}></label>
      <button class="btn primary" type="button" onclick={saveChampionship}>Save</button>
      <button class="btn danger sm" type="button" title="Delete this championship and its rounds' events (asks you to type the slug)" onclick={deleteChampionship}>Delete</button>
    </div>
    <p class="desc" style="margin-top:0.5rem">{statusOf(editing)}.</p>
    <p class={['msg', editMsg.kind]}>{editMsg.text}</p>

    <h4>Schedule<ConceptTip slug="schedule" /></h4>
    <p class="desc">The rounds this championship specifies, with the track and date planned for each. The results page shows a planned round until its event is uploaded. Adding or removing a round changes when the championship is complete. An event can still be uploaded as a round that is not listed here.</p>
    <div class="sched">
      {#each sched as r, i (i)}
        <div class="row">
          <span class="rn">R{i + 1}</span>
          <input type="text" placeholder="Track" bind:value={r.track}>
          <input type="text" placeholder="Date (e.g. Thu Oct 2)" bind:value={r.date}>
          <label class="field" title={define('double-points', 'Double points for this round')}>2× <input type="checkbox" bind:checked={r.doublePoints}></label>
          {#if i === sched.length - 1}
            <button class="btn danger sm" type="button" title="Remove the last round from the schedule" onclick={() => sched.pop()}>×</button>
          {/if}
        </div>
      {/each}
    </div>
    <div class="row">
      <button class="btn" type="button" onclick={() => sched.push({ round: sched.length + 1, track: '', date: '', doublePoints: false })}>+ Round</button>
      <button class="btn primary" type="button" onclick={saveSchedule}>Save schedule</button>
    </div>
    <p class={['msg', schedMsg.kind]}>{schedMsg.text}</p>
  </section>
{/if}

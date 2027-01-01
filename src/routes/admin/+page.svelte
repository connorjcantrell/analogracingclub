<script>
  import { untrack } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import PageTitle from '$lib/PageTitle.svelte';
  import AdminNav from '$lib/AdminNav.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import PhotoPanel from '$lib/PhotoPanel.svelte';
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

  // ---- The season this page is for -------------------------------------------
  // The page is one season's: its championships and their rounds, and the
  // events whose start time falls in it, with the upload for them. ?season=<slug>
  // picks it; without one, the season today falls in, else the newest. Seasons
  // themselves are managed in the Seasons section, whatever season is showing.
  const seasonToday = $derived(seasonAt(seasons, new Date()));
  const season = $derived(seasons.find((x) => x.slug === page.url.searchParams.get('season')) ?? seasonToday ?? seasons[0] ?? null);
  const seasonOf = (e) => seasonAt(seasons, e.startTime ?? NaN)?.slug ?? null;
  const seasonChampionships = $derived(championships.filter((c) => season && c.season === season.slug));
  const seasonEventList = $derived(events.filter((e) => season && seasonOf(e) === season.slug));
  // Events no season's window holds: shown apart, since they are on no season's page otherwise.
  const strayEvents = $derived(events.filter((e) => seasonOf(e) == null));
  let showStray = $state(false);
  const seasonHref = (x) => `/admin?season=${encodeURIComponent(x.slug)}`;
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
  // The chosen file's name, and whether a file is being dragged over the drop target.
  let fileName = $state('');
  let dragging = $state(false);
  const chose = () => { fileName = fileInput?.files?.[0]?.name ?? ''; };
  function dropped(e) {
    e.preventDefault();
    dragging = false;
    if (!e.dataTransfer?.files?.length) return;
    fileInput.files = e.dataTransfer.files;
    chose();
  }
  // Which of the lower sections is showing: one at a time, so the page stays short.
  let section = $state('events');
  let what = $state('round');
  let roundChampionship = $state('');
  let roundNumber = $state(1);
  // Once the admin has typed a round, fresh data must not put the default back over it.
  let roundTyped = $state(false);
  let eventName = $state('');
  let eventFormat = $state('');
  let countStake = $state(true);
  // A single session follows the Incremental format (its newest version)
  // unless the admin picks another: choosing "single session" selects it.
  const incremental = $derived(formats.filter((f) => f.id.startsWith('incremental/')).sort((a, b) => a.version - b.version).at(-1)?.id ?? null);
  $effect(() => { if (what === 'single' && incremental) eventFormat = incremental; });
  const uploadedRounds = (slug) => events.filter((e) => e.seriesSlug === slug).map((e) => e.round);
  // Keep the choices valid as the lists change, and default the round to the
  // first one of the chosen championship that has no event yet.
  $effect(() => {
    if (!seasonChampionships.some((c) => c.slug === roundChampionship)) roundChampionship = seasonChampionships.find((c) => !c.complete)?.slug ?? seasonChampionships[0]?.slug ?? '';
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
    // An event belongs to the season its start time falls in, whatever page it was uploaded from.
    const elsewhere = res.season && season && res.season !== season.slug ? `Its date falls in ${seasonName(res.season)}, so it is on that season's page.` : !res.season ? 'It is listed under events in no season.' : '';
    uploadMsg.set([`Uploaded event ${res.eventId}: ${res.track}, ${res.drivers} drivers, ${res.results} classified results. ${stake}`, elsewhere, ...(res.notes ?? []), discordText(res.discord), rolesText(res.roles)].filter(Boolean).join(' '), res.discord?.error || res.roles?.error ? 'err' : 'ok');
    fileInput.value = '';
    fileName = '';
    eventName = '';
    roundTyped = false;
    await refresh();
  }

  // A championship's rounds as the progress strip shows them: each with its
  // event when one is uploaded. Picking a round that has none sets the upload to it.
  const roundsOf = (c) => c.schedule.map((r) => ({ ...r, event: events.find((e) => e.seriesSlug === c.slug && e.round === r.round) ?? null }));
  function pickRound(c, r) {
    what = 'round'; roundChampionship = c.slug; roundNumber = r.round; roundTyped = true;
    uploadMsg.set(`Set to ${c.name}, round ${r.round}. Choose its file.`);
  }
  const isNext = (c, r) => what === 'round' && roundChampionship === c.slug && Number(roundNumber) === r.round;

  // ---- Events ---------------------------------------------------------------
  const trackOf = (e) => trackName(e) || '-';
  const sessionsOf = (e) => e.simsessions.map((s) => s.name).join(', ');
  const kindOf = (e) => (e.seriesSlug ? championshipName(e.seriesSlug) : e.eventType === 'special-qual-race' ? 'Special event' : 'Single session');
  const formatOf = (e) => e.formatLabel ?? '-';
  // The event whose photo panel is open beneath its line, if any.
  let photosFor = $state(null);
  const photoCount = (e) => (e.images?.length ? `${e.images.length} photo${e.images.length === 1 ? '' : 's'}` : 'Photos');
  async function removeEvent(e) {
    if (!confirm(`Remove event ${e._id} (${trackOf(e)}) from the graph? Its stored file is kept, so it can be uploaded again.`)) return;
    const res = await post(`/api/admin/events/${encodeURIComponent(e._id)}`, null, 'DELETE');
    if (!res.ok) return eventMsg.set(`Error: ${res.error}`, 'err');
    eventMsg.set(`Removed event ${e._id}.`, 'ok');
    await refresh();
  }
  // What a Discord post reported: that it went, or the error (see $lib/server/discord).
  const discordText = (d) => (!d ? 'Discord: no webhook configured.' : d.error ? `Discord: ${d.error}` : 'Posted to Discord.');
  // What the role sync reported (see $lib/server/discord/roles.js). Nothing when no bot is configured.
  const names = (xs) => (xs.length ? xs.join(', ') : 'nobody');
  const rolesText = (r) => (!r ? '' : r.error ? `Good Company: ${r.error}`
    : !r.season ? 'Good Company: no season to go by.'
    : `Good Company in ${r.season}: ${r.members.length} of ${r.rated} drivers (${names(r.members)}); added ${names(r.added)}, removed ${names(r.removed)}${r.unmatched.length ? `; not linked to Discord: ${r.unmatched.join(', ')} (link them under Accounts)` : ''}.`);
  async function syncRoles() {
    eventMsg.set('Bringing the Good Company role in step…');
    const res = await post('/api/admin/discord/roles');
    eventMsg.set(res.ok ? rolesText(res) : `Error: ${res.error}`, res.ok ? 'ok' : 'err');
  }
  let discordMsg = $state({});
  // The Discord posts for one event again: the Good Company welcome it earned, then its summary (see the route).
  async function postToDiscord(e) {
    discordMsg[e._id] = { text: 'Posting to Discord…', kind: '' };
    const res = await post(`/api/admin/events/${encodeURIComponent(e._id)}/discord`);
    discordMsg[e._id] = res.ok ? { text: 'Posted to Discord.', kind: 'ok' } : { text: `Error: ${res.error}`, kind: 'err' };
  }
  async function reprocess() {
    eventMsg.set('Processing…');
    const res = await post('/api/admin/reprocess');
    if (!res.ok) return eventMsg.set(`Error: ${res.error}`, 'err');
    eventMsg.set([`Processed ${res.processed} event${res.processed === 1 ? '' : 's'} again.`, rolesText(res.roles)].filter(Boolean).join(' '), res.roles?.error ? 'err' : 'ok');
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
  let newSlug = $state(''), newName = $state(''), newFormat = $state(''), newRounds = $state(8), newDrop = $state(0);
  // A new championship is this season's.
  const newSeason = $derived(season?.slug ?? '');
  $effect(() => { if (!formats.some((f) => f.id === newFormat)) newFormat = formats[0]?.id ?? ''; });
  const newFormatDesc = $derived(formats.find((f) => f.id === newFormat)?.description ?? '');
  async function createChampionship() {
    const res = await post('/api/admin/championships', { slug: newSlug.trim(), name: newName.trim(), season: newSeason || null, pointsFormat: newFormat, droppedRounds: Number(newDrop), rounds: Number(newRounds) });
    if (!res.ok) return newMsg.set(`Error: ${res.error}`, 'err');
    newMsg.set(`Created ${newName}.`, 'ok');
    editSlug = res.slug; openSlug = res.slug; adding = false;
    newSlug = ''; newName = '';
    await refresh();
  }

  let editSlug = $state('');
  // The championship whose form is open in the list (none to start with), and whether the new one's is.
  let openSlug = $state('');
  let adding = $state(false);
  const openChampionship = (slug) => { openSlug = openSlug === slug ? '' : slug; if (openSlug) editSlug = slug; editMsg.set(''); schedMsg.set(''); };
  let editName = $state(''), editSeason = $state(''), editFormat = $state(''), editDrop = $state(0);
  let sched = $state([]);
  const editing = $derived(championships.find((c) => c.slug === editSlug) ?? null);
  // Load the chosen championship into the form whenever the choice or the data changes.
  $effect(() => {
    if (!seasonChampionships.some((c) => c.slug === editSlug)) editSlug = seasonChampionships[0]?.slug ?? '';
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

{#if seasons.length}
  <nav class="season-nav" aria-label="Season">
    {#each seasons as x (x.slug)}
      <a href={seasonHref(x)} class={{ on: season?.slug === x.slug }} aria-current={season?.slug === x.slug ? 'page' : undefined}>{x.name}{#if x.slug === seasonToday?.slug}<i>now</i>{/if}</a>
    {/each}
    <button class="as-link manage" type="button" onclick={() => (section = 'seasons')}>Manage seasons</button>
  </nav>
{:else}
  <p class="desc">No season yet. <button class="as-link" type="button" onclick={() => (section = 'seasons')}>Create the first</button>: this page shows one season at a time, and an event counts toward the stake of the season its start time falls in.</p>
{/if}

<div class="desk">
  <section class="panel upload">
    <h3>Upload an event{#if season} to {season.name}{/if}</h3>
    <label class={['drop', { over: dragging, has: fileName }]} ondragover={(e) => { e.preventDefault(); dragging = true; }} ondragleave={() => (dragging = false)} ondrop={dropped}>
      <input type="file" accept="application/json,.json" bind:this={fileInput} onchange={chose}>
      {#if fileName}
        <strong>{fileName}</strong>
        <span>Choose another file</span>
      {:else}
        <strong>Drop the iRacing event file here</strong>
        <span>or choose it from your computer</span>
      {/if}
    </label>

    <div class="kinds" role="radiogroup" aria-label="What this event is">
      {#each [['round', 'Championship round'], ['single', 'Single session'], ['special', 'Special event']] as [id, label] (id)}
        <label class={{ on: what === id }} title={define(WHAT_CONCEPT[id])}><input type="radio" name="what" value={id} bind:group={what}>{label}</label>
      {/each}
    </div>

    {#if what === 'round'}
      {#if seasonChampionships.length}
        <div class="row">
          <label class="field">Championship
            <select bind:value={roundChampionship} onchange={() => (roundTyped = false)}>
              {#each seasonChampionships as c (c.slug)}<option value={c.slug}>{c.name}</option>{/each}
            </select>
          </label>
          <label class="field">Round <input type="number" min="1" bind:value={roundNumber} oninput={() => (roundTyped = true)}></label>
        </div>
      {:else}
        <p class="desc">{season ? `${season.name} has no championship yet.` : 'No championship exists yet.'} <button class="as-link" type="button" onclick={() => { section = 'championships'; adding = true; }}>Create one</button>, or upload this as a single session.</p>
      {/if}
    {:else}
      <div class="row">
        <label class="field">Event name <input type="text" placeholder="Defaults to the track" size="20" bind:value={eventName}></label>
        <label class="field" title={define('points-format')}>Points format
          <select bind:value={eventFormat}>
            {#each formats as f (f.id)}<option value={f.id}>{f.label}</option>{/each}
          </select>
        </label>
      </div>
    {/if}

    <label class="field stake-line" title={define('stake-exclusion')}><input type="checkbox" bind:checked={countStake}>
      <span>Counts toward stake
        <small>
          {#if !countStake}Left out. A championship round still counts for the standings.
          {:else if !seasons.length}No season exists yet, so it would count toward none.
          {:else if seasonToday}For the season its start time falls in. Today that is {seasonToday.name}.
          {:else}For the season its start time falls in. No season covers today.{/if}
        </small>
      </span>
    </label>

    <div class="row upload-go">
      <button class="btn primary" type="button" onclick={upload}>Upload event</button>
      <span class="muted">The file is kept unchanged. Uploading the same event again replaces it.</span>
    </div>
    <p class={['msg', uploadMsg.kind]} aria-live="polite">{uploadMsg.text}</p>
  </section>

  <section class="panel progress">
    <h3>Championship rounds</h3>
    {#if !seasonChampionships.length}
      <p class="empty">{season ? `${season.name} has no championship yet.` : 'No championship yet.'} Its rounds show here once one exists.</p>
    {/if}
    {#each seasonChampionships as c (c.slug)}
      <div class="champ">
        <p class="champ-head">
          <strong>{c.name}</strong>
          <span class={{ done: c.complete }}>{c.roundsUploaded} of {c.roundsSpecified} uploaded{c.complete ? ', complete' : ''}</span>
          <button class="as-link" type="button" onclick={() => { section = 'championships'; if (openSlug !== c.slug) openChampionship(c.slug); }}>Schedule</button>
        </p>
        <ol class={['rounds', { compact: c.complete }]}>
          {#each roundsOf(c) as r (r.round)}
            <li class={{ filed: r.event, next: !r.event && isNext(c, r) }}>
              {#if r.event}
                <a href={`/results/${encodeURIComponent(r.event._id)}`} title={`${trackOf(r.event)}, ${fmtDate(r.event.startTime)}. Open its results.`}>
                  <b>{r.round}</b><span>{trackOf(r.event)}</span>
                </a>
              {:else}
                <button type="button" title={`Upload round ${r.round} next`} onclick={() => pickRound(c, r)}>
                  <b>{r.round}</b><span>{r.track || 'Not planned yet'}{r.date ? `, ${r.date}` : ''}</span>
                </button>
              {/if}
              {#if r.multiplier > 1}<i title={define('double-points', 'Double points for this round')}>2×</i>{/if}
            </li>
          {/each}
        </ol>
      </div>
    {/each}
    {#if seasonChampionships.some((c) => !c.complete)}<p class="desc">A filled round has its event. Pick an open one to upload it next.</p>{/if}
  </section>
</div>

<div class="sections" role="tablist">
  {#each [['events', 'Events', seasonEventList.length], ['championships', 'Championships', seasonChampionships.length], ['seasons', 'Seasons', seasons.length]] as [id, label, count] (id)}
    <button type="button" role="tab" aria-selected={section === id} class={{ on: section === id }} onclick={() => (section = id)}>{label}<span>{count}</span></button>
  {/each}
</div>

{#if section === 'events'}
  <section class="panel">
    {#if !seasonEventList.length}
      <p class="empty">{season ? `No events in ${season.name} yet.` : 'No events uploaded yet.'} Drop an event file above to upload the first.</p>
    {:else}
      <ul class="events">
        {#each seasonEventList as e (e._id)}
          <li class={{ open: photosFor === e._id }}>
            <span class="where">
              <a href={`/results/${encodeURIComponent(e._id)}`} title={`Sessions: ${sessionsOf(e)}`}>{trackOf(e)}</a>
              <b>{#if e.seriesSlug}{kindOf(e)}, round {e.round}{:else}{kindOf(e)}{e.title && e.title !== trackOf(e) ? `: ${e.title}` : ''}{/if}</b>
            </span>
            <span class="when">{fmtDate(e.startTime)}</span>
            <span class="how" title={define('points-format')}>{formatOf(e)}</span>
            <span class="stake" title="The season whose stake this event's points count toward">{e.stakeExcluded ? 'Left out of stake' : e.stakeSeason ? `${seasonName(e.stakeSeason)} stake` : 'No season'}</span>
            <span class="acts">
              <button class={['btn', 'sm', { primary: photosFor === e._id }]} type="button" aria-expanded={photosFor === e._id} title="Upload event photos, pick the featured one" onclick={() => (photosFor = photosFor === e._id ? null : e._id)}>{photoCount(e)}</button>
              <button class="btn sm" type="button" title="Post this event to the club's Discord again: the Good Company welcome for anyone who entered with it, then the top eight of its results with a link to the standings" onclick={() => postToDiscord(e)}>Discord</button>
              <a class="btn sm" href={`/api/admin/events/${encodeURIComponent(e._id)}/download`} title="Download the original file, as it was uploaded">Download</a>
              <button class="btn sm danger" type="button" onclick={() => removeEvent(e)}>Remove</button>
            </span>
          </li>
          {#if discordMsg[e._id]}
            <li class="note"><p class={['msg', discordMsg[e._id].kind]} aria-live="polite">{discordMsg[e._id].text}</p></li>
          {/if}
          {#if photosFor === e._id}
            <li class="photos">{#key e._id}<PhotoPanel event={e} />{/key}</li>
          {/if}
        {/each}
      </ul>
    {/if}
    {#if strayEvents.length}
      <div class="row foot">
        <button class="as-link" type="button" aria-expanded={showStray} onclick={() => (showStray = !showStray)}>{showStray ? 'Hide' : 'Show'} {strayEvents.length} event{strayEvents.length === 1 ? '' : 's'} in no season</button>
        <span class="muted">No season's window holds their start time, so they count toward no stake and are on no season's page.</span>
      </div>
      {#if showStray}
        <ul class="events stray">
          {#each strayEvents as e (e._id)}
            <li>
              <span class="where"><a href={`/results/${encodeURIComponent(e._id)}`}>{trackOf(e)}</a><b>{kindOf(e)}{e.seriesSlug ? `, round ${e.round}` : ''}</b></span>
              <span class="when">{fmtDate(e.startTime)}</span>
              <span class="how">{formatOf(e)}</span>
              <span class="stake">No season</span>
              <span class="acts"><button class="btn sm danger" type="button" onclick={() => removeEvent(e)}>Remove</button></span>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
    {#if events.length}
      <div class="row foot">
        <button class="btn sm" type="button" onclick={reprocess}>Process every event again</button>
        <span class="muted">Applies the club's rules to every stored event again, in every season. Nothing is uploaded again.</span>
      </div>
      <div class="row foot">
        <button class="btn sm" type="button" onclick={syncRoles}>Sync Good Company</button>
        <span class="muted">Makes the Discord role's members the drivers under the season's median incidents per corner, with two or more of its events completed. Runs after every upload too; the welcome goes with the event's Discord posts.</span>
      </div>
    {/if}
    <p class={['msg', eventMsg.kind]} aria-live="polite">{eventMsg.text}</p>
  </section>
{:else if section === 'championships'}
  <section class="panel">
    <p class="desc">{define('championship', "A season's one scored competition.")}<ConceptTip slug="championship" /> {season ? `${season.name}'s. ` : ''}Open one to change it or its schedule.</p>
    {#if !seasonChampionships.length}<p class="empty">{season ? `${season.name} has no championship yet.` : 'No championship yet.'} Add the first below.</p>{/if}
    <ul class="champs">
      {#each seasonChampionships as c (c.slug)}
        <li class={{ open: openSlug === c.slug }}>
          <button class="summary" type="button" aria-expanded={openSlug === c.slug} onclick={() => openChampionship(c.slug)}>
            <strong>{c.name}</strong>
            <span>{c.season ? seasonName(c.season) : 'No season'}</span>
            <span>{statusOf(c)}</span>
            <span>{formatLabel(c.format)}</span>
            <span>{c.dropCount} dropped</span>
            <i aria-hidden="true">{openSlug === c.slug ? '−' : '+'}</i>
          </button>
          {#if openSlug === c.slug && editing?.slug === c.slug}
            <div class="edit">
              <div class="row">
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
              </div>
              <p class={['msg', editMsg.kind]} aria-live="polite">{editMsg.text}</p>

              <h4>Schedule<ConceptTip slug="schedule" /></h4>
              <p class="desc">The track and date planned for each round. The results page shows a planned round until its event is uploaded.</p>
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
              <p class={['msg', schedMsg.kind]} aria-live="polite">{schedMsg.text}</p>

              <div class="row danger-zone">
                <button class="btn danger sm" type="button" onclick={deleteChampionship}>Delete {c.name}</button>
                <span class="muted">Deletes its schedule and its rounds' events, after you type its slug ({c.slug}). The stored files are kept.</span>
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ul>

    {#if adding}
      <h4>New championship{#if season} in {season.name}{/if}</h4>
      <div class="row">
        <label class="field">Name <input type="text" placeholder="Fall 2026" size="20" bind:value={newName}></label>
        <label class="field" title="Its address on the site, in lower case with hyphens">Slug <input type="text" placeholder="fall-2026" size="14" bind:value={newSlug}></label>
        <label class="field" title="How many rounds the championship specifies">Rounds <input type="number" min="1" bind:value={newRounds}></label>
        <label class="field" title={define('dropped-round', "How many of each driver's lowest-scoring rounds are left out of their total")}>Dropped rounds <input type="number" min="0" bind:value={newDrop}></label>
        <label class="field">Points format
          <select bind:value={newFormat}>
            {#each formats as f (f.id)}<option value={f.id}>{f.label}</option>{/each}
          </select>
        </label>
      </div>
      <p class="desc">{newFormatDesc}</p>
      <div class="row">
        <button class="btn primary" type="button" onclick={createChampionship}>Create championship</button>
        <button class="btn" type="button" onclick={() => (adding = false)}>Cancel</button>
      </div>
    {:else}
      <div class="row foot"><button class="btn" type="button" onclick={() => (adding = true)}>+ New championship</button></div>
    {/if}
    <p class={['msg', newMsg.kind]} aria-live="polite">{newMsg.text}</p>
  </section>
{:else}
  <section class="panel">
    <p class="desc">{define('season', 'A window of time. Every event counts toward the stake of the season its start time falls in.')}<ConceptTip slug="season" /> Without an end date a season runs until the next one starts.</p>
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
                    {#if season?.slug !== x.slug}<a class="btn sm" href={seasonHref(x)}>Open</a>{/if}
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
      <button class="btn primary" type="button" onclick={createSeason}>Create season</button>
    </div>
    <p class={['msg', seasonMsg.kind]} aria-live="polite">{seasonMsg.text}</p>
  </section>
{/if}

<style>
  /* The seasons, one of which the page is showing. */
  .season-nav { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; margin: -0.4rem 0 1.2rem; }
  .season-nav a { padding: 0.4rem 0.9rem; border: 1px solid var(--border); border-radius: var(--radius); color: var(--muted); text-decoration: none; font-family: var(--display); font-size: 0.85rem; letter-spacing: 0.06em; text-transform: uppercase; }
  .season-nav a:hover { color: var(--text); }
  .season-nav a.on { color: var(--text); border-color: var(--accent); }
  .season-nav i { margin-left: 0.5rem; color: var(--accent); font-style: normal; font-size: 0.72rem; }
  .season-nav .manage { margin-left: auto; font-size: 0.85rem; }

  /* Filing an event and the championships' rounds, side by side: what the admin comes here for. */
  .desk { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); gap: 1.2rem; align-items: start; }
  .desk .panel { margin: 0; }
  .drop { display: grid; gap: 0.25rem; justify-items: center; text-align: center; padding: 1.6rem 1rem; margin: 0.4rem 0 1rem; border: 1px dashed var(--border); border-radius: 4px; cursor: pointer; }
  .drop:hover, .drop.over, .drop:focus-within { border-color: var(--accent); }
  .drop.has { border-style: solid; border-color: var(--accent); }
  .drop strong { font-family: var(--display); font-weight: 500; font-size: 1.05rem; letter-spacing: 0.03em; text-transform: uppercase; overflow-wrap: anywhere; }
  .drop span { color: var(--muted); font-size: 0.9rem; }
  .drop input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .kinds { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.9rem; }
  .kinds label { padding: 0.35rem 0.8rem; border: 1px solid var(--border); border-radius: var(--radius); color: var(--muted); font-family: var(--display); font-size: 0.8rem; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; }
  .kinds label.on { color: var(--text); border-color: var(--accent); }
  .kinds label:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  .kinds input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .stake-line { display: flex; align-items: flex-start; gap: 0.6rem; margin: 0.9rem 0 0.2rem; }
  .stake-line input { margin-top: 0.25rem; }
  .stake-line small { display: block; color: var(--muted); font-size: 0.85rem; }
  .upload-go { margin-top: 1rem; align-items: center; }
  .upload-go .muted { font-size: 0.85rem; flex: 1; min-width: 12rem; }
  .as-link { background: none; border: 0; padding: 0; color: var(--accent); font: inherit; cursor: pointer; text-decoration: underline; }

  /* The rounds of each championship: a filled marker has its event, an open one is waiting for it. */
  .champ + .champ { margin-top: 1.3rem; padding-top: 1.1rem; border-top: 1px solid var(--border); }
  .champ-head { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; margin: 0 0 0.6rem; }
  .champ-head strong { font-family: var(--display); font-weight: 500; letter-spacing: 0.04em; text-transform: uppercase; }
  .champ-head span { color: var(--muted); font-size: 0.9rem; margin-left: auto; }
  .champ-head .as-link { font-size: 0.9rem; }
  /* A complete championship needs no attention: its rounds are markers only, each a link to its results. */
  .rounds.compact { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .rounds.compact a { display: block; width: auto; padding: 0; border: 0; }
  .rounds.compact span { display: none; }
  .rounds.compact i { position: static; transform: none; margin-left: 0.2rem; }
  .rounds.compact li { display: flex; align-items: center; }
  .champ-head span.done { color: var(--accent); }
  .rounds { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.25rem; }
  .rounds li { position: relative; }
  .rounds a, .rounds button { display: grid; grid-template-columns: 1.7rem 1fr; align-items: center; gap: 0.7rem; width: 100%; padding: 0.3rem 2.2rem 0.3rem 0.3rem; background: none; border: 1px solid transparent; border-radius: var(--radius); color: var(--muted); font: inherit; font-size: 0.92rem; text-align: left; text-decoration: none; cursor: pointer; }
  .rounds b { display: grid; place-items: center; width: 1.7rem; height: 1.7rem; border: 1px solid var(--border); border-radius: 50%; font-family: var(--display); font-weight: 500; font-size: 0.85rem; color: var(--muted); }
  .rounds span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rounds .filed a { color: var(--text); }
  .rounds .filed b { background: var(--accent); border-color: var(--accent); color: var(--bg); }
  .rounds a:hover, .rounds button:hover { border-color: var(--border); }
  .rounds .next button { border-color: var(--accent); color: var(--text); }
  .rounds .next b { border-color: var(--accent); color: var(--accent); }
  .rounds i { position: absolute; right: 0.6rem; top: 50%; transform: translateY(-50%); color: var(--accent); font-style: normal; font-family: var(--display); font-size: 0.8rem; }

  /* One of the three lower sections at a time. */
  .sections { display: flex; gap: 0.4rem; margin: 2rem 0 0.8rem; border-bottom: 1px solid var(--border); }
  .sections button { padding: 0.6rem 1rem; margin-bottom: -1px; background: none; border: 0; border-bottom: 2px solid transparent; color: var(--muted); font-family: var(--display); font-size: 0.95rem; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; }
  .sections button.on { color: var(--text); border-bottom-color: var(--accent); }
  .sections button span { margin-left: 0.5rem; color: var(--muted); font-size: 0.8rem; }

  /* Events, one line each. */
  .events { list-style: none; margin: 0; padding: 0; }
  .events li { display: grid; grid-template-columns: minmax(0, 1fr) 6.5rem 7.5rem 9.5rem auto; gap: 1rem; align-items: center; padding: 0.6rem 0; border-top: 1px solid var(--border); font-size: 0.95rem; }
  .events li:first-child { border-top: 0; }
  .events .where { min-width: 0; }
  .events .where a { display: block; color: var(--text); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .events .where a:hover { color: var(--accent); }
  .events .where b { display: block; color: var(--muted); font-weight: 400; font-size: 0.82rem; }
  .events .when, .events .how, .events .stake { color: var(--muted); font-size: 0.88rem; }
  .events .acts { display: flex; gap: 0.4rem; }
  /* An event's photo panel, beneath its line, the width of the list. */
  .events li.photos { display: block; border-top: 0; padding-top: 0; }
  .events li.note { display: block; border-top: 0; padding: 0 0 0.6rem; }
  .events li.note .msg { margin: 0; }
  .events li.open { border-bottom: 0; }
  .events.stray { margin-top: 0.6rem; border-top: 1px solid var(--border); }
  .foot { margin-top: 1rem; align-items: center; }
  .foot .muted { font-size: 0.85rem; }

  /* Championships: a line each, opening to its form and schedule. */
  .champs { list-style: none; margin: 0.6rem 0 0; padding: 0; }
  .champs li { border-top: 1px solid var(--border); }
  .champs li:last-child { border-bottom: 1px solid var(--border); }
  .summary { display: grid; grid-template-columns: minmax(8rem, 1.4fr) 1fr 1.6fr 1fr 1fr 1.5rem; gap: 1rem; align-items: center; width: 100%; padding: 0.8rem 0; background: none; border: 0; color: var(--muted); font: inherit; font-size: 0.92rem; text-align: left; cursor: pointer; }
  .summary strong { color: var(--text); font-family: var(--display); font-weight: 500; letter-spacing: 0.04em; text-transform: uppercase; }
  .summary i { font-style: normal; color: var(--accent); font-size: 1.2rem; text-align: right; }
  .summary:hover strong { color: var(--accent); }
  .champs .edit { padding: 0.4rem 0 1.4rem; }
  .danger-zone { margin-top: 1.4rem; padding-top: 1rem; border-top: 1px solid var(--border); align-items: center; }
  .danger-zone .muted { font-size: 0.85rem; flex: 1; min-width: 14rem; }

  @media (max-width: 900px) {
    .desk { grid-template-columns: 1fr; }
    .events li { grid-template-columns: 1fr auto; gap: 0.2rem 1rem; }
    .events .where { grid-column: 1; }
    .events .where a { white-space: normal; }
    .events .when, .events .how, .events .stake { grid-column: 1; }
    .events .acts { grid-column: 2; grid-row: 1 / span 2; align-self: start; }
    .summary { grid-template-columns: 1fr 1.5rem; gap: 0.2rem 1rem; }
    .summary span { grid-column: 1; }
    .summary i { grid-column: 2; grid-row: 1; }
  }
</style>

<script>
  // The followed YouTube channels and every video found on them. A video is
  // shown under the race that ran just before it went up (see
  // $lib/server/videos); the admin can hide one that is not the club's.
  import { invalidateAll } from '$app/navigation';
  import PageTitle from '$lib/PageTitle.svelte';
  import AdminNav from '$lib/AdminNav.svelte';
  import ConceptTip from '$lib/ConceptTip.svelte';
  import { post } from '$lib/api.js';
  import { fmtDate } from '$lib/format.js';

  let { data } = $props();
  const channels = $derived(data.channels);
  const videos = $derived(data.videos);
  const refresh = () => invalidateAll();

  class Msg {
    text = $state('');
    kind = $state('');
    set(text, kind = '') { this.text = text; this.kind = kind; }
  }
  const videoMsg = new Msg();
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  let newChannel = $state('');
  let polling = $state(false);
  async function addChannel() {
    const input = newChannel.trim();
    if (!input) return videoMsg.set('Paste a channel URL or @handle first.', 'err');
    videoMsg.set('Looking up the channel…');
    const res = await post('/api/admin/channels', { channel: input });
    videoMsg.set(res.ok ? `Following ${res.name}: ${plural(res.added, 'video')} found.` : `Error: ${res.error}`, res.ok ? 'ok' : 'err');
    if (res.ok) newChannel = '';
    await refresh();
  }
  async function removeChannel(c) {
    if (!confirm(`Stop following ${c.name}? Its videos come off the site too.`)) return;
    const res = await post(`/api/admin/channels/${encodeURIComponent(c.id)}`, null, 'DELETE');
    videoMsg.set(res.ok ? `Removed ${c.name} and ${plural(res.videos, 'video')}.` : `Error: ${res.error}`, res.ok ? 'ok' : 'err');
    await refresh();
  }
  async function pollNow() {
    polling = true;
    videoMsg.set('Checking channels…');
    const res = await post('/api/admin/videos/poll', null);
    polling = false;
    if (!res.ok) return videoMsg.set(`Error: ${res.error}`, 'err');
    const failed = (res.results ?? []).filter((r) => r.error).map((r) => `${r.channel}: ${r.error}`).join('; ');
    videoMsg.set(`${plural(res.added, 'new video')}.${failed ? ` Failed: ${failed}` : ''}`, failed ? 'err' : 'ok');
    await refresh();
  }
  async function toggleHidden(v) {
    const res = await post(`/api/admin/videos/${encodeURIComponent(v.id)}`, { hidden: !v.hidden }, 'PATCH');
    if (!res.ok) return videoMsg.set(`Error: ${res.error}`, 'err');
    await refresh();
  }
  const eventLabel = (e) => (!e ? 'No race before it'
    : e.series ? `${e.series} R${e.round ?? '?'}${e.track ? ` · ${e.track}` : ''}`
    : e.title || e.track || 'Single session');
</script>

<svelte:head>
  <title>Videos · Admin · Analog Racing Club</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="topbar">
  <PageTitle inline>Admin</PageTitle>
  <button class="btn sm" type="button" onclick={refresh}>↻ Refresh</button>
</div>
<AdminNav />

<section class="panel">
  <h3>YouTube channels<ConceptTip slug="channel" /></h3>
  <p class="desc">Follow the channels that stream or upload the club's races. Any video from them with analogracingclub.com in its description is picked up and shown beneath the results of the race that ran just before it, on the homepage and the results page.
    {#if data.pollMinutes > 0}Channels are checked every {data.pollMinutes} minutes.{:else}Channels are only checked when you ask.{/if}</p>
  {#if !channels.length}
    <p class="empty">No channels yet.</p>
  {:else}
    <table>
      <thead><tr><th>Channel</th><th>Last checked</th><th>Matched</th><th></th></tr></thead>
      <tbody>
        {#each channels as c (c.id)}
          <tr>
            <td><a class="link" href={c.url} target="_blank" rel="noopener">{c.name}</a></td>
            <td class={{ muted: !c.lastError }}>
              {#if c.lastError}<span class="err">Error: {c.lastError}</span>
              {:else}{c.lastPolledAt ? fmtDate(c.lastPolledAt) : 'never'}{/if}
            </td>
            <td class="num">{c.lastCount ?? 0}</td>
            <td><button class="btn sm danger" type="button" onclick={() => removeChannel(c)}>Remove</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
  <div class="row foot">
    <label class="field">Channel <input type="text" size="34" placeholder="https://www.youtube.com/@channel" bind:value={newChannel} onkeydown={(e) => e.key === 'Enter' && addChannel()}></label>
    <button class="btn primary" type="button" onclick={addChannel}>Follow</button>
    <button class="btn" type="button" disabled={polling || !channels.length} onclick={pollNow}>{polling ? 'Checking…' : 'Check now'}</button>
  </div>
  <p class={['msg', videoMsg.kind]} aria-live="polite">{videoMsg.text}</p>
</section>

<section class="panel">
  <h3>Videos<ConceptTip slug="video" /></h3>
  <p class="desc">Every matched video, newest first, with the race it is shown under. Hide one to keep it off the site.</p>
  {#if !videos.length}
    <p class="empty">No videos matched yet.</p>
  {:else}
    <div class="shot-admin">
      {#each videos as v (v.id)}
        <figure class={['shot-admin-item', 'video-admin-item', { 'is-hidden': v.hidden }]}>
          <a href={v.url} target="_blank" rel="noopener"><img src={v.thumbnail} alt=""></a>
          <div class="cap">
            {v.title}
            <span class="muted">{v.channelName} · {fmtDate(v.publishedAt)}</span>
            <span class={['muted', { err: !v.event }]}>{eventLabel(v.event)}</span>
          </div>
          <div class="row">
            <button class="btn sm" type="button" onclick={() => toggleHidden(v)}>{v.hidden ? 'Show' : 'Hide'}</button>
          </div>
        </figure>
      {/each}
    </div>
  {/if}
</section>

<style>
  .foot { margin-top: 0.8rem; }
</style>

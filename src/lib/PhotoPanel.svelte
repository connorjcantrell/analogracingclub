<script>
  // One event's event photos, for the admin page: upload new ones, pick the
  // featured one, remove any. Keeps its own copy of the list, which every
  // change replaces with what the server holds afterwards.
  import { api, post, readJson } from './api.js';
  import { compress } from './compress.js';

  let { event } = $props();
  // Seeded from the event, then owned here.
  // svelte-ignore state_referenced_locally
  let images = $state(event.images ?? []);
  // svelte-ignore state_referenced_locally
  let featured = $state(event.featuredImage ?? null);
  let msg = $state({ text: '', kind: '' });
  let fileInput = $state(null);
  let busy = $state(false);
  const say = (text, kind = '') => { msg = { text, kind }; };
  const id = $derived(encodeURIComponent(event._id));
  const take = (photos) => { if (photos) { images = photos.images; featured = photos.featuredImage; } };

  async function refresh() {
    const cur = await api(`/api/subsessions/${id}`);
    if (cur && !cur.error) take({ images: cur.images ?? [], featuredImage: cur.featuredImage ?? null });
  }

  async function upload() {
    const files = [...(fileInput?.files ?? [])];
    if (!files.length) return say('Choose one or more pictures first.', 'err');
    busy = true;
    try {
      const form = new FormData();
      let shrunk = 0;
      for (const [i, f] of files.entries()) {
        say(`Preparing ${i + 1} of ${files.length}…`);
        const out = await compress(f);
        if (out !== f) shrunk++;
        form.append('images', out, out.name);
      }
      say(`Uploading${shrunk ? ` (${shrunk} resized)` : ''}…`);
      const r = await fetch(`/api/admin/events/${id}/photos`, { method: 'POST', body: form });
      if (r.status === 401) { location.href = '/login?returnTo=%2Fadmin'; return; }
      const res = await readJson(r);
      const failed = (res.failed ?? []).map((f) => `${f.name}: ${f.error}`).join('; ');
      say(res.ok ? `Added ${res.added.length}.${failed ? ` Skipped ${failed}.` : ''}` : `Error: ${res.error ?? failed}`, res.ok ? 'ok' : 'err');
      fileInput.value = '';
      if (res.photos) take(res.photos); else await refresh();
    } finally { busy = false; }
  }

  async function remove(img) {
    if (!confirm(`Remove ${img.name ?? 'this picture'}?`)) return;
    const res = await post(`/api/admin/events/${id}/photos?url=${encodeURIComponent(img.url)}`, null, 'DELETE');
    if (!res.ok) return say(`Error: ${res.error}`, 'err');
    say('Removed.', 'ok');
    take(res.photos);
  }

  // One featured photo per event: picking another replaces it, picking it again clears it.
  async function star(img) {
    const isFeatured = img.url === featured;
    const res = await post(`/api/admin/events/${id}/featured`, { url: isFeatured ? null : img.url }, 'PUT');
    if (!res.ok) return say(`Error: ${res.error}`, 'err');
    say(isFeatured ? 'Featured photo cleared.' : 'Featured photo set.', 'ok');
    take(res.photos);
  }
</script>

<div class="photos-panel">
  <div class="row">
    <input type="file" accept="image/*" multiple bind:this={fileInput} disabled={busy}>
    <button class="btn sm primary" type="button" onclick={upload} disabled={busy}>Upload</button>
    <span class="muted">JPEG, PNG, GIF or WebP, up to 8 MB each; bigger pictures are shrunk before they go. The featured one stands for the event on the home page and in link previews.</span>
  </div>
  {#if images.length}
    <div class="shots">
      {#each images as img (img.url)}
        {@const isFeatured = img.url === featured}
        <figure class={{ featured: isFeatured }}>
          <img src={img.url} alt={img.name ?? ''} loading="lazy">
          <figcaption class="row">
            <button class={['btn', 'sm', { primary: isFeatured }]} type="button" onclick={() => star(img)}>{isFeatured ? '★ Featured' : '☆ Feature'}</button>
            <button class="btn sm danger" type="button" onclick={() => remove(img)}>Remove</button>
          </figcaption>
        </figure>
      {/each}
    </div>
  {:else}
    <p class="desc">No pictures yet.</p>
  {/if}
  <p class={['msg', msg.kind]} aria-live="polite">{msg.text}</p>
</div>

<style>
  .photos-panel { padding: 0.4rem 0 0.6rem; }
  .photos-panel .muted { font-size: 0.85rem; flex: 1; min-width: 14rem; }
  .shots { display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: 0.8rem; margin-top: 0.8rem; }
  .shots figure { margin: 0; border: 1px solid var(--border); border-radius: 4px; overflow: hidden; background: var(--bg); }
  .shots figure.featured { border-color: var(--accent); }
  .shots img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; }
  .shots figcaption { padding: 0.45rem; gap: 0.4rem; }
</style>

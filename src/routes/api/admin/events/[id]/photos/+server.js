import { json } from '@sveltejs/kit';
import { getSubsession } from '$lib/server/api/queries.js';
import { saveImage, deleteImage } from '$lib/server/images.js';
import { addPhotos, removePhoto } from '$lib/server/photos/index.js';

// An event's event photos (see $lib/server/photos). The files go to the images
// directory, content-addressed under the event's id, and the graph records
// their URLs; the snapshot the pages read follows the ledger, so the next
// request shows them.

// POST: multipart upload, field `images`, one or more files. Appends; a file
// uploaded twice lands once.
export async function POST({ params, request }) {
  if (!(await getSubsession(params.id))) return json({ error: 'event not found' }, { status: 404 });
  let form;
  try { form = await request.formData(); } catch { return json({ error: 'expected multipart/form-data' }, { status: 400 }); }
  const files = form.getAll('images').filter((f) => typeof f === 'object' && f.name && f.size > 0);
  if (!files.length) return json({ error: 'no image files in upload' }, { status: 400 });
  const added = [];
  const failed = [];
  for (const f of files) {
    try { added.push(await saveImage(params.id, Buffer.from(await f.arrayBuffer()), f.name)); } catch (e) { failed.push({ name: f.name, error: e.message }); }
  }
  const photos = added.length ? await addPhotos(params.id, added) : null;
  return json({ ok: added.length > 0, added, failed, photos }, { status: added.length ? 200 : 400 });
}

// DELETE ?url=: drop one photo, and its file.
export async function DELETE({ params, url }) {
  const target = url.searchParams.get('url');
  if (!target) return json({ error: 'url required' }, { status: 400 });
  if (!(await getSubsession(params.id))) return json({ error: 'event not found' }, { status: 404 });
  const photos = await removePhoto(params.id, target);
  await deleteImage(target);
  return json({ ok: true, removed: target, photos });
}

import { json } from '@sveltejs/kit';
import { getSubsession } from '$lib/server/api/queries.js';
import { setFeatured } from '$lib/server/photos/index.js';

// PUT { url }: make one of the event's photos the featured one, the picture
// that stands for the event on the home page and in link previews; null
// clears it.
export async function PUT({ params, request }) {
  if (!(await getSubsession(params.id))) return json({ error: 'event not found' }, { status: 404 });
  let body = {};
  try { body = await request.json(); } catch { /* an empty body clears it */ }
  try {
    const photos = await setFeatured(params.id, body?.url ?? null);
    return json({ ok: true, featuredImage: photos.featuredImage, photos });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

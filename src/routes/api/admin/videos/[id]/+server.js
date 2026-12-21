import { json } from '@sveltejs/kit';
import { setVideoHidden } from '$lib/server/videos/index.js';

// PATCH /api/admin/videos/:id { hidden }: keep a false positive off the site.
export async function PATCH({ params, request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  const res = await setVideoHidden(params.id, body.hidden);
  if (res.error) return json({ error: res.error }, { status: 404 });
  return json({ ok: true, id: params.id, hidden: !!body.hidden });
}

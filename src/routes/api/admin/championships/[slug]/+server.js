import { json } from '@sveltejs/kit';
import { updateChampionship, deleteChampionship } from '$lib/server/club/championships.js';

// PATCH { name?, season?, pointsFormat?, droppedRounds?, schedule? }: only the
// fields given change. `schedule` is the full list of planned rounds, each
// { track, date, doublePoints }.
export async function PATCH({ params, request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  try {
    await updateChampionship(params.slug, body);
    return json({ ok: true, slug: params.slug });
  } catch (e) {
    return json({ error: e.message }, { status: e.message === 'championship not found' ? 404 : 400 });
  }
}

// DELETE ?confirm=<slug>: removes the championship, its schedule and its
// rounds' events. The stored files stay.
export async function DELETE({ params, url }) {
  if (url.searchParams.get('confirm') !== params.slug) return json({ error: `confirmation required: pass ?confirm=${params.slug}` }, { status: 409 });
  try {
    return json({ ok: true, deleted: params.slug, ...(await deleteChampionship(params.slug)) });
  } catch (e) {
    return json({ error: e.message }, { status: 404 });
  }
}

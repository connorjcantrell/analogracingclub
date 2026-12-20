import { json } from '@sveltejs/kit';
import { updateSeason, deleteSeason, seasonDate } from '$lib/server/season.js';

export async function PATCH({ params, request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  const patch = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.startsAt !== undefined) {
    const d = seasonDate(body.startsAt);
    if (!d) return json({ error: 'startsAt must be YYYY-MM-DD' }, { status: 400 });
    patch.startsAt = d;
  }
  if (body.endsAt !== undefined) {
    const d = seasonDate(body.endsAt);
    if (d === undefined) return json({ error: 'endsAt must be YYYY-MM-DD or empty' }, { status: 400 });
    patch.endsAt = d;
  }
  try {
    const updated = await updateSeason(params.slug, patch);
    return json({ ok: true, slug: params.slug, updated: Object.keys(updated) });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

export async function DELETE({ params }) {
  try {
    await deleteSeason(params.slug);
    return json({ ok: true, deleted: params.slug });
  } catch (e) {
    return json({ error: e.message }, { status: 404 });
  }
}

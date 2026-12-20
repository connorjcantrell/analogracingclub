import { json } from '@sveltejs/kit';
import { listSeasons, createSeason, seasonDate, publicSeason } from '$lib/server/season.js';

export async function GET() {
  return json((await listSeasons()).map(publicSeason));
}

export async function POST({ request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  const startsAt = seasonDate(body.startsAt), endsAt = seasonDate(body.endsAt);
  if (startsAt === undefined || endsAt === undefined) return json({ error: 'dates must be YYYY-MM-DD' }, { status: 400 });
  if (!startsAt) return json({ error: 'startsAt required' }, { status: 400 });
  try {
    return json({ ok: true, slug: await createSeason({ name: body.name, startsAt, endsAt }), created: true });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

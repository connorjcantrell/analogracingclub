import { json } from '@sveltejs/kit';
import { createChampionship } from '$lib/server/club/championships.js';
import { listSeries } from '$lib/server/api/queries.js';

export async function GET() {
  return json(await listSeries());
}

// POST { slug, name, season, pointsFormat, droppedRounds, rounds }: `rounds`
// is how many rounds the championship specifies; `pointsFormat` a format's
// short id, such as fast-four/v2.
export async function POST({ request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  try {
    const slug = await createChampionship({
      slug: body.slug, name: body.name, season: body.season || null, pointsFormat: body.pointsFormat,
      droppedRounds: body.droppedRounds ?? 0, rounds: body.rounds,
    });
    return json({ ok: true, slug, created: true });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

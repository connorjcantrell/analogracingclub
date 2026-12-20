import { json } from '@sveltejs/kit';
import { getSeries } from '$lib/server/api/queries.js';
import { publicSeries } from '$lib/server/views.js';

export async function GET({ params }) {
  const s = await getSeries(params.slug);
  if (!s) return json({ error: 'championship not found' }, { status: 404 });
  return json({ ...publicSeries(s), season: s.season, schedule: s.schedule });
}

import { json } from '@sveltejs/kit';
import { getSeries } from '$lib/server/api/queries.js';
import { computeStandings } from '$lib/server/standings/index.js';
import { publicSeries } from '$lib/server/views.js';

export async function GET({ url }) {
  const slug = url.searchParams.get('series');
  const s = slug ? await getSeries(slug) : null;
  if (!s) return json({ error: 'championship not found' }, { status: 404 });
  return json({ series: publicSeries(s), ...(await computeStandings({ seriesSlug: slug })) });
}

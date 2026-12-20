import { json } from '@sveltejs/kit';
import { listSubsessions } from '$lib/server/api/queries.js';

export async function GET({ url }) {
  return json(await listSubsessions({ seriesSlug: url.searchParams.get('series') }));
}

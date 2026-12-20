import { json } from '@sveltejs/kit';
import { listSeries } from '$lib/server/api/queries.js';
import { publicSeries } from '$lib/server/views.js';

// Championships. The path keeps the old code's word for them.
export async function GET({ url }) {
  return json((await listSeries({ status: url.searchParams.get('status') })).map(publicSeries));
}

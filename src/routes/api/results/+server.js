import { json } from '@sveltejs/kit';
import { resultsView, SPECIAL_SLUG } from '$lib/server/views.js';

export async function GET({ url }) {
  const slug = url.searchParams.get('special') === '1' ? SPECIAL_SLUG : url.searchParams.get('series');
  const view = await resultsView(slug);
  return view ? json(view) : json({ error: 'championship not found' }, { status: 404 });
}

import { redirect } from '@sveltejs/kit';
import { resultsIndex, legacyEventId, stakeSeasonOf } from '$lib/server/results.js';
import { resultsLink } from '$lib/format.js';

// ?season=<slug> narrows the list to one season; absent, every race shows.
// Older links to one event (?event=<id>, ?series=&round=) go to its page.
export async function load({ url }) {
  if (url.searchParams.has('event') || url.searchParams.has('series')) {
    const id = await legacyEventId(url);
    if (id != null) redirect(301, resultsLink(id));
  }
  const results = await resultsIndex(url.searchParams.get('season'));
  return { results };
}

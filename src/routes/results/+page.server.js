import { redirect } from '@sveltejs/kit';
import { resultsIndex, legacyEventId, stakeSeasonOf } from '$lib/server/results.js';
import { resultsLink } from '$lib/format.js';
import { cleanDriverIds } from '$lib/server/stake/index.js';

// ?season=<slug> narrows the list to one season; absent, every race shows.
// Older links to one event (?event=<id>, ?series=&round=) go to its page.
export async function load({ url }) {
  if (url.searchParams.has('event') || url.searchParams.has('series')) {
    const id = await legacyEventId(url);
    if (id != null) redirect(301, resultsLink(id));
  }
  const results = await resultsIndex(url.searchParams.get('season'));
  // The clean check beside a name, per season the list's events belong to.
  const seasons = [...new Set(results.events.map(stakeSeasonOf).filter(Boolean))];
  const cleanBySeason = Object.fromEntries(await Promise.all(seasons.map(async (slug) => [slug, await cleanDriverIds({ seasonSlug: slug })])));
  return { results, cleanBySeason };
}

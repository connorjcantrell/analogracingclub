import { getSeries } from '$lib/server/api/queries.js';
import { computeStandings } from '$lib/server/standings/index.js';
import { pickSeries } from '$lib/server/pick.js';
import { publicSeries } from '$lib/server/views.js';
import { cleanDriverIds } from '$lib/server/stake/index.js';

// Standings are per championship; single sessions and special events have none.
export async function load({ url }) {
  const pick = await pickSeries(url);
  if (!pick.slug) return { pick, standings: null };
  // The clean check beside a name is the season's stake rule, not the championship's own green (see cleanDriverIds).
  const [s, standings, cleanDrivers] = await Promise.all([getSeries(pick.slug), computeStandings({ seriesSlug: pick.slug }), cleanDriverIds({ seriesSlug: pick.slug })]);
  return { pick, standings: { series: publicSeries(s), ...standings, cleanDrivers } };
}

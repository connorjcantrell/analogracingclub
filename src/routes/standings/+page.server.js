import { getSeries } from '$lib/server/api/queries.js';
import { computeStandings } from '$lib/server/standings/index.js';
import { pickSeries } from '$lib/server/pick.js';
import { publicSeries } from '$lib/server/views.js';

// Standings are per championship; single sessions and special events have none.
export async function load({ url }) {
  const pick = await pickSeries(url);
  if (!pick.slug) return { pick, standings: null };
  const [s, standings] = await Promise.all([getSeries(pick.slug), computeStandings({ seriesSlug: pick.slug })]);
  return { pick, standings: { series: publicSeries(s), ...standings } };
}

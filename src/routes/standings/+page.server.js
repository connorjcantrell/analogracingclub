import { getSeries } from '$lib/server/api/queries.js';
import { computeStandings } from '$lib/server/standings/index.js';
import { pickSeries } from '$lib/server/pick.js';
import { publicSeries } from '$lib/server/views.js';

// Standings are per championship; single sessions and special events have none.
export async function load({ url }) {
  const pick = await pickSeries(url);
  if (!pick.slug) return { pick, standings: null };
  const s = await getSeries(pick.slug);
  return { pick, standings: { series: publicSeries(s), ...(await computeStandings({ seriesSlug: pick.slug })) } };
}

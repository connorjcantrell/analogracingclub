import { listSubsessions, listSeries } from '$lib/server/api/queries.js';
import { listPointsFormats } from '$lib/server/points/index.js';
import { listSeasons, publicSeason } from '$lib/server/season.js';

// The gate ran in hooks.server.js; this just gathers what the page shows. The
// page changes things through /api/admin/* and calls invalidateAll() to run this again.
export async function load() {
  const [seasons, championships, events, formats] = await Promise.all([listSeasons(), listSeries(), listSubsessions(), listPointsFormats()]);
  return {
    seasons: seasons.map(publicSeason),
    championships,
    events: events.sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? '')),
    formats: formats.map(({ id, label, description }) => ({ id, label, description })),
  };
}

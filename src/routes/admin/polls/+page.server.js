import { pollsFor, now } from '$lib/server/poll/index.js';
import { listSeries } from '$lib/server/api/queries.js';
import { listSeasons, publicSeason } from '$lib/server/season.js';
import { pickStakeSeason } from '$lib/server/home.js';

// The gate ran in hooks.server.js. The page changes things through
// /api/admin/polls and calls invalidateAll() to run this again.
export async function load({ locals }) {
  const [polls, seasons, championships] = await Promise.all([pollsFor({ account: locals.account ?? null, admin: true }), listSeasons(), listSeries()]);
  return {
    polls,
    seasons: seasons.map(publicSeason),
    stakeSeason: pickStakeSeason(seasons, now())?.slug ?? null,
    championships: championships.map((c) => ({ slug: c.slug, name: c.name, rounds: c.schedule.length })),
    now: now().toISOString(),
  };
}

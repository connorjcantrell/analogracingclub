import { latestResult, championship, recentMedia, recentVideos, clubRate, TOP } from '$lib/server/home.js';
import { pollsFor } from '$lib/server/poll/index.js';

// The homepage: a carousel of the newest race photos, a row of the last
// uploaded race videos, the club's next event as a banner, then the last
// uploaded race's top eight beside the championship's top eight after its
// last round, then the club's incidents per corner race by race.
//
// The banner's "Next race" comes from the club's Discord events on main.
// Reading them is not on the new stack yet, so `upcoming` is null and the
// banner shows the season as it stands.
//
// A poll that is running is shown above everything else, with a link to its
// own page (/polls/<slug>). A signed-in driver also sees how many of their
// stake points they have placed.
export async function load({ locals }) {
  const [latest, champ, media, videos, rate, polls] = await Promise.all([latestResult(), championship(), recentMedia(), recentVideos(), clubRate(), pollsFor({ account: locals?.account ?? null })]);
  const running = polls.filter((p) => p.status === 'open').map((p) => ({ slug: p.slug, name: p.name, closesAt: p.closesAt, points: p.mine?.points ?? null, placed: p.mine?.placed ?? null }));
  return { polls: running, upcoming: null, eventsOn: false, latest, championship: champ, media, videos, top: TOP, clubRate: rate };
}

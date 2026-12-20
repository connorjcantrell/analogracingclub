import { latestResult, championship, recentMedia, recentVideos, clubRate, TOP } from '$lib/server/home.js';
import { upcomingEvent, eventsConfigured } from '$lib/server/discord/events.js';

// The homepage: a carousel of the newest race photos, a row of the last
// uploaded race videos, the club's next Discord event (when a bot is
// configured to read them) as a banner, then the last uploaded race's top
// eight beside the championship's top eight after its last round, then the
// club's incidents per corner race by race.
export async function load({ locals }) {
  const [upcoming, latest, champ, media, videos, rate] = await Promise.all([
    upcomingEvent(locals.db),
    latestResult(locals.db),
    championship(locals.db),
    recentMedia(locals.db),
    recentVideos(locals.db),
    clubRate(locals.db),
  ]);
  return { upcoming, eventsOn: eventsConfigured(), latest, championship: champ, media, videos, top: TOP, clubRate: rate };
}

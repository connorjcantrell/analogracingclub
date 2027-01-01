import { latestResult, championship, recentMedia, recentVideos, clubRate, TOP } from '$lib/server/home.js';
import { pollsFor } from '$lib/server/poll/index.js';
import { pollPage } from '$lib/poll-board.js';
import { upcomingEvent, eventsConfigured } from '$lib/server/discord/events.js';

// The homepage, in one column: a carousel of the newest event photos, the last
// uploaded race's top eight, a row of the last uploaded race videos, the
// championship's top eight after its last round, the club's next event as a
// banner, then the club's incidents per corner race by race.
//
// The banner's "Next race" is the club's next scheduled Discord event (see
// $lib/server/discord/events.js); with none, or no bot configured, the banner
// shows the season as it stands.
//
// A poll that is running is shown above everything else, with a link to its
// own page (/polls/<slug>). A signed-in driver also sees how many of their
// stake points they have placed.
export async function load({ locals }) {
  const [latest, champ, media, videos, rate, polls, upcoming] = await Promise.all([latestResult(), championship(), recentMedia(), recentVideos(), clubRate(), pollsFor({ account: locals?.account ?? null }), upcomingEvent()]);
  // Who leads each: the options that would win if it closed now, three at most.
  const leading = (p) => (p.standing ?? []).filter((r) => r.points > 0).slice(0, Math.min(3, p.kind === 'schedule-poll' ? p.rounds.length : p.winnerCount)).map((r) => r.label);
  // Schedule polls held together are one entry, as they are one page: it
  // names who leads each round, and adds up the driver's points across them.
  const pages = [];
  for (const p of polls.filter((x) => x.status === 'open')) {
    const page = p.group ? pages.find((g) => g[0].group === p.group) : null;
    if (page) page.push(p); else pages.push([p]);
  }
  const sum = (list, f) => (list.every((p) => p.mine == null) ? null : list.reduce((a, p) => a + (f(p) ?? 0), 0));
  const running = pages.map((list) => {
    const page = pollPage(list);
    const first = page.polls[0];
    return {
      slug: first.slug, name: page.heading, closesAt: first.closesAt, points: sum(page.polls, (p) => p.mine?.points), placed: sum(page.polls, (p) => p.mine?.placed),
      leading: page.polls.length > 1 ? page.polls.flatMap((p) => leading(p).slice(0, 1).map((label) => `round ${p.rounds[0]} ${label}`)) : leading(first),
    };
  });
  return { polls: running, upcoming, eventsOn: eventsConfigured(), latest, championship: champ, media, videos, top: TOP, clubRate: rate };
}

import { pollsFor, now } from '$lib/server/poll/index.js';
import { pollListing } from '$lib/poll-board.js';

// The polls page (https://analogracingclub.com/concept/polls-page): the polls
// running, and those that closed recently, each linking to its own page
// (/polls/<slug>). Shown as whoever is looking may see it (see pollsFor).
export async function load({ locals }) {
  const at = now();
  const account = locals.account ?? null;
  const { active, recent } = pollListing(await pollsFor({ account, at }), at);
  const brief = (p) => ({
    slug: p.slug, name: p.name, kind: p.kind, status: p.status, opensAt: p.opensAt, closesAt: p.closesAt, note: p.note,
    championship: p.championship?.name ?? null, rounds: p.rounds, ballots: p.ballots, winnerCount: p.winnerCount,
    winners: p.result?.winners.map((w) => w.label) ?? [], followedBy: p.followedBy, mine: p.mine ? { placed: p.mine.placed, points: p.mine.points } : null,
  });
  return { active: active.map(brief), recent: recent.map(brief), signedIn: Boolean(account), linked: account?.driverId != null };
}

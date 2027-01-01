import { json } from '@sveltejs/kit';
import { createPoll, pollsFor } from '$lib/server/poll/index.js';

// Every poll as the admin sees it: with the tally while it is open and each driver's ballot.
export async function GET({ locals }) {
  return json(await pollsFor({ account: locals.account ?? null, admin: true }));
}

// POST { kind, name, note?, closesAt, opensAt?, winnerCount?, options? | shortlistOf?,
//        stakeSeason?, stakePointsTotal?, championship?, rounds?, roundCount? }
// `kind` is car-poll, track-poll or schedule-poll. `options` is a list of
// names; `shortlistOf` the slug of the poll whose winners are the options
// instead: a follow-on poll (concept/follow-on-poll), made once the poll it
// follows has closed, with a `winnerCount` of its own. A schedule poll
// (concept/schedule-poll) names its `championship` and the `rounds` of its
// schedule it is linked to ("1", "1, 7" or "2-6"): one round is won by its top
// track, several by as many top tracks, in an order the admin sets after.
export async function POST({ request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  try {
    return json({ ok: true, ...(await createPoll(body)) });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

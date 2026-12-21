import { json } from '@sveltejs/kit';
import { createPoll, pollsFor } from '$lib/server/poll/index.js';

// Every poll as the admin sees it: with the tally while it is open and each driver's ballot.
export async function GET({ locals }) {
  return json(await pollsFor({ account: locals.account ?? null, admin: true }));
}

// POST { kind, name, note?, closesAt, opensAt?, winnerCount?, options? | shortlistOf?, narrowTo?,
//        stakeSeason?, stakePointsTotal?, championship?, rounds?, roundCount?, perRound? }
// `kind` is car-poll, track-poll or schedule-poll. `options` is a list of
// names; `shortlistOf` the slug of the poll whose winners are the options
// instead. A schedule poll names its `championship` and the `rounds` being
// voted on ("1, 7" or "2-6"); `perRound` makes one poll per round. `narrowTo`
// makes a two-stage poll: a first stage that selects that many, and a final
// between them that waits for the admin to start it.
export async function POST({ request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  try {
    return json({ ok: true, ...(await createPoll(body)) });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

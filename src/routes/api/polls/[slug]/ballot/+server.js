import { json } from '@sveltejs/kit';
import { saveBallot } from '$lib/server/poll/index.js';

// PUT { allocations: { <option key>: <stake points>, ... } }: save the
// signed-in driver's ballot in this poll. Saving again replaces it, and a
// ballot that places nothing is withdrawn.
export async function PUT({ params, request, locals }) {
  const account = locals.account ?? null;
  if (!account) return json({ error: 'sign in to place your stake points' }, { status: 401 });
  if (account.driverId == null) return json({ error: 'this account is not linked to a driver, so it holds no stake points' }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  try {
    return json({ ok: true, ...(await saveBallot(params.slug, account.driverId, body.allocations)) });
  } catch (e) {
    return json({ error: e.message }, { status: e.message === 'poll not found' ? 404 : 400 });
  }
}

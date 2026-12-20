import { json } from '@sveltejs/kit';
import { retakeStakePoints } from '$lib/server/poll/index.js';

// POST: take the poll's stake points again from its season's stake as it stands now.
export async function POST({ params }) {
  try {
    return json({ ok: true, ...(await retakeStakePoints(params.slug)) });
  } catch (e) {
    return json({ error: e.message }, { status: e.message === 'poll not found' ? 404 : 400 });
  }
}

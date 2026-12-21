import { json } from '@sveltejs/kit';
import { putOnSchedule } from '$lib/server/poll/index.js';

// POST { rounds? }: put a closed schedule poll's winners on its championship's
// schedule. A poll for one round needs nothing more. A poll for several rounds
// elects tracks without their order, so `rounds` says it: round → option key.
export async function POST({ params, request }) {
  const body = await request.json().catch(() => null);
  try {
    return json({ ok: true, ...(await putOnSchedule(params.slug, body?.rounds ?? null)) });
  } catch (e) {
    return json({ error: e.message }, { status: e.message === 'poll not found' ? 404 : 400 });
  }
}

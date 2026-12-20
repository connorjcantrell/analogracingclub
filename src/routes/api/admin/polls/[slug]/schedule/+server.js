import { json } from '@sveltejs/kit';
import { putOnSchedule } from '$lib/server/poll/index.js';

// POST: put a closed schedule poll's winners on its championship's schedule.
export async function POST({ params }) {
  try {
    return json({ ok: true, ...(await putOnSchedule(params.slug)) });
  } catch (e) {
    return json({ error: e.message }, { status: e.message === 'poll not found' ? 404 : 400 });
  }
}

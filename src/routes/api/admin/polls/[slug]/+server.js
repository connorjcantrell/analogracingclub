import { json } from '@sveltejs/kit';
import { updatePoll, deletePoll, closeNow, now } from '$lib/server/poll/index.js';

const status = (e) => (e.message === 'poll not found' ? 404 : 400);

// PATCH { name?, note?, opensAt?, closesAt?, winnerCount?, options?, closeNow?, startNow? }:
// only the fields given change. `closeNow` closes the poll at this moment,
// along with any schedule polls that share its window (see closeNow).
// `startNow` opens it at this moment: with `closesAt`, that is how the final
// stage of a two-stage poll is started.
export async function PATCH({ params, request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  try {
    const { closeNow: closing, startNow, ...patch } = body;
    if (closing) {
      const res = await closeNow(params.slug);
      return json({ ok: true, slug: params.slug, closesAt: res.closesAt, closed: res.closed, notes: res.notes });
    }
    if (startNow) patch.opensAt = now();
    const { poll, notes } = await updatePoll(params.slug, patch);
    return json({ ok: true, slug: poll.slug, closesAt: poll.closesAt, notes });
  } catch (e) {
    return json({ error: e.message }, { status: status(e) });
  }
}

// DELETE ?confirm=<slug>: removes the poll and its ballots.
export async function DELETE({ params, url }) {
  if (url.searchParams.get('confirm') !== params.slug) return json({ error: `confirmation required: pass ?confirm=${params.slug}` }, { status: 409 });
  try {
    return json({ ok: true, ...(await deletePoll(params.slug)) });
  } catch (e) {
    return json({ error: e.message }, { status: status(e) });
  }
}

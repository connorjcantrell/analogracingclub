import { json } from '@sveltejs/kit';
import { removeEvent } from '$lib/server/upload/index.js';

// DELETE: take an event out of the graph. Its stored file stays, so it can be uploaded again.
export async function DELETE({ params }) {
  if (!(await removeEvent(params.id))) return json({ error: 'event not found' }, { status: 404 });
  return json({ ok: true, deleted: params.id });
}

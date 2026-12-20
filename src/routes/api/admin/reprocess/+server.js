import { json } from '@sveltejs/kit';
import { reprocessAll } from '$lib/server/upload/index.js';

// POST: process every stored event again from its raw graph. Nothing is lifted again.
export async function POST() {
  return json({ ok: true, ...(await reprocessAll()) });
}

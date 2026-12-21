import { json } from '@sveltejs/kit';
import { pollAll } from '$lib/server/videos/index.js';

// POST: read every followed channel now.
export async function POST() {
  const results = await pollAll();
  return json({ ok: true, added: results.reduce((n, r) => n + (r.added ?? 0), 0), results });
}

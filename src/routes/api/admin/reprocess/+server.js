import { json } from '@sveltejs/kit';
import { reprocessAll } from '$lib/server/upload/index.js';
import { rolesConfigured, syncGoodCompany } from '$lib/server/discord/roles.js';

// POST: process every stored event again from its raw graph. Nothing is lifted
// again. The "Good Company" role follows (see $lib/server/discord/roles.js).
export async function POST() {
  const done = await reprocessAll();
  const roles = rolesConfigured() ? await syncGoodCompany().catch((e) => ({ error: e.message })) : null;
  return json({ ok: true, ...done, roles });
}

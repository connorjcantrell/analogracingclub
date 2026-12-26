import { json } from '@sveltejs/kit';
import { rolesConfigured, syncGoodCompany } from '$lib/server/discord/roles.js';

// POST: make the "Good Company" role's members the rule's, now (see src/lib/server/discord/roles.js).
export async function POST() {
  if (!rolesConfigured()) return json({ error: 'DISCORD_BOT_TOKEN, DISCORD_GUILD_ID and DISCORD_GOOD_COMPANY_ROLE_ID are not all set' }, { status: 503 });
  try {
    return json({ ok: true, ...(await syncGoodCompany()) });
  } catch (e) {
    return json({ error: e.message }, { status: 502 });
  }
}

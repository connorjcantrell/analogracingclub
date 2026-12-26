import { json } from '@sveltejs/kit';
import { memberSuggestions } from '$lib/server/discord/roles.js';

// GET: the Discord server's members, and a proposed member for each driver
// not yet linked to one, by name (see src/lib/server/discord/roles.js suggestLinks).
export async function GET() {
  try {
    return json({ ok: true, ...(await memberSuggestions()) });
  } catch (e) {
    return json({ error: e.message }, { status: /not both set/.test(e.message) ? 503 : 502 });
  }
}

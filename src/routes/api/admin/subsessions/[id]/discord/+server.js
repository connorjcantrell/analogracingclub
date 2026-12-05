import { json } from '@sveltejs/kit';
import { discordConfigured, postResultToDiscord } from '$lib/server/discord/index.js';

// POST — post a stored result to the club's Discord: its top eight overall, the
// championship's standings (a league round only) and the season's stake, as
// pictures (see src/lib/server/discord).
export async function POST({ locals, params }) {
  if (!discordConfigured()) return json({ error: 'DISCORD_WEBHOOK_URL is not set' }, { status: 503 });
  try {
    const out = await postResultToDiscord(locals.db, params.id);
    return json({ ok: true, id: params.id, ...out });
  } catch (e) {
    return json({ error: e.message }, { status: /no such result/.test(e.message) ? 404 : 502 });
  }
}

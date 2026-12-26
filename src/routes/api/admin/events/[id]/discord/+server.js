import { json } from '@sveltejs/kit';
import { discordConfigured, postResultToDiscord } from '$lib/server/discord/index.js';

// POST: the Discord posts for a stored event again, from what is stored: the
// Good Company welcome for the drivers who entered with it, as the season
// stood after it, then its summary (the top eight of its results, linking the
// standings); see src/lib/server/discord. `results` is { posted, welcome,
// text }. No role is changed.
export async function POST({ params }) {
  if (!discordConfigured()) return json({ error: 'DISCORD_WEBHOOK_URL is not set' }, { status: 503 });
  try {
    const results = await postResultToDiscord(params.id);
    return json({ ok: true, id: params.id, results });
  } catch (e) {
    return json({ error: e.message }, { status: /no such event/.test(e.message) ? 404 : 502 });
  }
}

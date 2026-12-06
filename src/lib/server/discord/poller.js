// Sends the Discord posts waiting their turn (see index.js sendDue): every
// half minute, started once per process from the request hook, the first
// pass soon after boot so posts queued before a restart go out. The timers
// are unref'd so they never hold the process open at shutdown. Nothing runs
// with no webhook configured.
import { discordConfigured, sendDue } from './index.js';

export const DISCORD_QUEUE_POLL_MS = 30_000;
let started = false;

export function startDiscordPoller(db) {
  if (started || !discordConfigured()) return;
  started = true;
  const run = async () => {
    try {
      const sent = await sendDue(db);
      if (sent.length) console.log(`[discord] sent ${sent.join(', ')}`);
    } catch (e) { console.error('[discord] queue check failed', e); }
  };
  setTimeout(run, 5_000).unref();
  setInterval(run, DISCORD_QUEUE_POLL_MS).unref();
}

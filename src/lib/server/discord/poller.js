// Two timers, each started once per process from the request hook, unref'd
// so they never hold the process open at shutdown:
//
//   startDiscordPoller — sends the Discord posts waiting their turn (see
//   index.js sendDue) every half minute, the first pass soon after boot so
//   posts queued before a restart go out. Nothing runs with no webhook.
//
//   startDiscordEventsPoller — re-reads the server's scheduled events into
//   Mongo (see events.js syncEvents) every EVENTS_POLL_MS for the homepage's
//   next-event card. Nothing runs without a bot token and guild id.
import { discordConfigured, sendDue } from './index.js';
import { eventsConfigured, syncEvents, EVENTS_POLL_MS } from './events.js';

export const DISCORD_QUEUE_POLL_MS = 30_000;
let started = false;
let eventsStarted = false;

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

export function startDiscordEventsPoller(db) {
  if (eventsStarted || !eventsConfigured()) return;
  eventsStarted = true;
  let last = -1;
  const run = async () => {
    try {
      const n = await syncEvents(db);
      if (n !== last) console.log(`[discord] ${n} scheduled event${n === 1 ? '' : 's'}`);
      last = n;
    } catch (e) { console.error('[discord] events check failed:', e.message ?? e); }
  };
  setTimeout(run, 7_000).unref();
  setInterval(run, EVENTS_POLL_MS).unref();
}

// One timer, started once per process when the app is ready (see
// src/hooks.server.js), unref'd so it never holds the process open at
// shutdown: it re-reads the server's scheduled events into the graph (see
// events.js syncEvents) every EVENTS_POLL_MS for the homepage's next-event
// banner. Nothing runs without a bot token and server id.
import { eventsConfigured, syncEvents, EVENTS_POLL_MS } from './events.js';

let started = false;

export function startDiscordEventsPoller() {
  if (started || !eventsConfigured()) return;
  started = true;
  let last = -1;
  const run = async () => {
    try {
      const n = await syncEvents();
      if (n !== last) console.log(`[discord] ${n} scheduled event${n === 1 ? '' : 's'}`);
      last = n;
    } catch (e) { console.error('[discord] events check failed:', e.message ?? e); }
  };
  setTimeout(run, 7_000).unref();
  setInterval(run, EVENTS_POLL_MS).unref();
}

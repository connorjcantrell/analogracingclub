// The Next race banner (https://analogracingclub.com/concept/next-race-banner):
// the club's next Discord event on the homepage: its name, when and where,
// and its cover (the description and the interested count stay on Discord).
// Discord lists a server's scheduled events to a bot that is a member of it
// (GET /guilds/{id}/scheduled-events; the webhook the result posts use can
// only write, so this needs a bot token). poller.js reads the list every
// EVENTS_POLL_MS and keeps it in the graph (graph/discord-events), so the
// homepage never waits on Discord: it takes the nearest event from there
// (see nextEvent). Both DISCORD_BOT_TOKEN and DISCORD_GUILD_ID must be set;
// with either empty nothing is fetched and the homepage shows no event.
import { graph, rewrite } from '../graph/index.js';
import { graphs, ids, arc, index, triple, ref, int, str, bool, dateTime, tail, RDF_TYPE, RDFS_LABEL } from '../graph/terms.js';
import { DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, SITE_ORIGIN } from '../config.js';
import { DISCORD_URL } from '../../links.js';

export const API = 'https://discord.com/api/v10';
export const CDN = 'https://cdn.discordapp.com';
/** How often the server's events are re-read. */
export const EVENTS_POLL_MS = 10 * 60_000;
/** A scheduled event nobody started is still "next" this long past its start. */
export const STALE_MS = 3 * 60 * 60_000;

// Discord's status and entity_type codes.
export const STATUS = { SCHEDULED: 1, ACTIVE: 2, COMPLETED: 3, CANCELED: 4 };
export const ENTITY = { STAGE: 1, VOICE: 2, EXTERNAL: 3 };

export const eventsConfigured = () => Boolean(DISCORD_BOT_TOKEN && DISCORD_GUILD_ID);

/** The event's cover picture on Discord's CDN, or null without one. */
export const coverUrl = (ev, size = 1024) => (ev?.image ? `${CDN}/guild-events/${ev.id}/${ev.image}.png?size=${size}` : null);

/** The invite, opening on the event: Discord's own "Copy Event Link" shape, so a non-member lands on the join screen. */
export const eventLink = (id) => `${DISCORD_URL}?event=${id}`;

const iso = (v) => (v == null ? null : new Date(v).toISOString());

/** The stored shape of one event from the API. Pure. */
export const toStored = (ev, now = new Date()) => ({
  id: String(ev.id),
  name: ev.name ?? '',
  startsAt: iso(ev.scheduled_start_time),
  endsAt: ev.scheduled_end_time ? iso(ev.scheduled_end_time) : null,
  status: ev.status,
  // Where it happens: an external event's place, else the voice or stage channel (named by id only).
  location: ev.entity_type === ENTITY.EXTERNAL ? (ev.entity_metadata?.location ?? '') : '',
  image: coverUrl(ev),
  recurring: Boolean(ev.recurrence_rule),
  fetchedAt: iso(now),
});

const EVENT = arc('DiscordEvent');

/** The triples for the stored events. Pure. */
export function eventTriples(events) {
  const out = [];
  for (const e of events) {
    const s = ids.discordEvent(e.id);
    out.push(triple(s, RDF_TYPE, ref(EVENT)), triple(s, RDFS_LABEL, str(e.name ?? '')), triple(s, arc('status'), int(e.status ?? 0)));
    out.push(triple(s, arc('recurring'), bool(e.recurring)));
    if (e.startsAt) out.push(triple(s, arc('startsAt'), dateTime(e.startsAt)));
    if (e.endsAt) out.push(triple(s, arc('endsAt'), dateTime(e.endsAt)));
    if (e.location) out.push(triple(s, arc('location'), str(e.location)));
    if (e.image) out.push(triple(s, arc('image'), str(e.image)));
    if (e.fetchedAt) out.push(triple(s, arc('fetchedAt'), dateTime(e.fetchedAt)));
  }
  return out;
}

/** The events the graph's triples describe, soonest first. Pure. */
export function readEvents(triples) {
  const g = index(triples);
  return g.typed(EVENT).map((s) => ({
    id: tail(s), name: g.text(s, RDFS_LABEL) ?? '', startsAt: iso(g.text(s, arc('startsAt'))), endsAt: iso(g.text(s, arc('endsAt'))),
    status: g.number(s, arc('status')) ?? 0, location: g.text(s, arc('location')) ?? '', image: g.text(s, arc('image')),
    recurring: g.flag(s, arc('recurring')) ?? false, fetchedAt: iso(g.text(s, arc('fetchedAt'))),
  })).sort((a, b) => (a.startsAt ?? '').localeCompare(b.startsAt ?? '') || a.id.localeCompare(b.id));
}

export const loadEvents = async () => readEvents(await graph().getGraph(graphs.discordEvents));

/**
 * Pure. The nearest event to show: one under way, else the earliest still to
 * come. A scheduled event nobody started is dropped STALE_MS after its start,
 * so a forgotten event does not sit on the homepage for a week. Null with
 * nothing to show.
 */
export function nextEvent(events, now = new Date()) {
  const t = now.getTime();
  const live = events.filter((e) => {
    if (e.status === STATUS.ACTIVE) return true;
    if (e.status !== STATUS.SCHEDULED) return false;
    return new Date(e.startsAt).getTime() > t - STALE_MS;
  });
  live.sort((a, b) => {
    const act = (e) => (e.status === STATUS.ACTIVE ? 0 : 1);
    return act(a) - act(b) || new Date(a.startsAt) - new Date(b.startsAt);
  });
  return live[0] ?? null;
}

/** Read the server's scheduled events (those scheduled or under way) from Discord. */
export async function fetchGuildEvents({ fetch: f = fetch, token = DISCORD_BOT_TOKEN, guildId = DISCORD_GUILD_ID } = {}) {
  const res = await f(`${API}/guilds/${encodeURIComponent(guildId)}/scheduled-events`, {
    headers: { Authorization: `Bot ${token}`, 'User-Agent': `DiscordBot (${SITE_ORIGIN}, 1.0)`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Discord events: HTTP ${res.status}${res.status === 401 || res.status === 403 ? ' (is the bot in the server, and the token right?)' : ''}`);
  const list = await res.json();
  if (!Array.isArray(list)) throw new Error('Discord events: unexpected response');
  return list;
}

/**
 * Fetch the server's events and make the graph match: each stored or
 * refreshed, and any no longer listed (ended, cancelled, deleted) gone.
 * Returns how many are stored.
 */
export async function syncEvents(opts = {}) {
  const now = opts.now ?? new Date();
  const list = await fetchGuildEvents(opts);
  const events = list.map((e) => toStored(e, now));
  await rewrite(graphs.discordEvents, () => eventTriples(events));
  return events.length;
}

/** The homepage's event: the nearest stored one, shaped for the page, or null. */
export async function upcomingEvent(now = new Date()) {
  if (!eventsConfigured()) return null;
  const ev = nextEvent(await loadEvents(), now);
  if (!ev) return null;
  return {
    id: ev.id,
    name: ev.name,
    startsAt: ev.startsAt,
    endsAt: ev.endsAt,
    live: ev.status === STATUS.ACTIVE,
    location: ev.location,
    image: ev.image,
    link: eventLink(ev.id),
  };
}

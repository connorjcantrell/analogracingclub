// The event summary post (https://analogracingclub.com/concept/event-summary-post):
// the club's Discord hears of each uploaded event in plain text: first, when
// the event brought anyone into good company, a post welcoming them (roles.js
// welcomeMessage); then the results post, the top eight of the event's
// results with their points under a heading that links the results page, and
// a line linking the championship standings after it (a championship round
// only). A driver linked to a Discord account on the accounts page is tagged;
// the rest are named (see links.js).
//
// Posting happens on upload (src/routes/api/admin/upload) and on demand from
// the admin page's event list, where an event's Discord button posts it
// again from what is stored (src/routes/api/admin/events/[id]/discord). The
// webhook URL is DISCORD_WEBHOOK_URL; with it unset nothing is sent and the
// caller is told so.
import { resultEvent, resultsIndex } from '../results.js';
import { getSeries } from '../api/queries.js';
import { DISCORD_WEBHOOK_URL, DISCORD_GOOD_COMPANY_ROLE_ID, SITE_ORIGIN } from '../config.js';
import { driverName, eventTitle, roundTable } from '../../format.js';
import { loadLinks, tag, mentionedUsers, mentionedRoles } from './links.js';
import { enteredGoodCompany, welcomeMessage } from './roles.js';
import { sendMessage } from './webhook.js';
export { sendMessage } from './webhook.js';

/** How many drivers the results list names. */
export const TOP = 8;

/**
 * Pure. The event's results, by the round's overall order (points across
 * its sessions, then the feature finish; see format.js roundTable), each
 * with those points: [{ custId, name, points }].
 */
export const resultOrder = (sub) => roundTable(sub).map((d) => ({ custId: d.custId, name: driverName(d.name), points: d.total }));

/**
 * Pure. The race the message names: "round 6 of 6 at Knockhill Racing
 * Circuit" for a championship round (just "round 6" with no schedule), else
 * the track alone, "Long Beach Street Circuit". The track's configuration is
 * not named.
 */
export function raceLine(ev, series = null) {
  const track = ev.sub?.track?.name || eventTitle(ev);
  if (ev.kind !== 'round' || ev.round == null) return track;
  const total = series?.schedule?.length ?? 0;
  return `round ${ev.round}${total >= ev.round ? ` of ${total}` : ''} at ${track}`;
}

/**
 * Pure. The message's text from a summary (see resultSummary): the results'
 * top TOP as numbered lines, each driver with their points, under a heading
 * that links the results page (the link in angle brackets, so Discord adds
 * no preview card), then one line linking the championship standings after
 * the round (left out when the event has none). Each driver is tagged when
 * `links` (custId → Discord user id) knows them, else named. The welcome is
 * its own post (welcomePost).
 */
export function resultMessage({ race, url, results, standingsUrl = null, afterRound = null, links = new Map(), top = TOP }) {
  const lines = [`[Results · ${race}](<${url}>)`, ...results.slice(0, top).map((d, i) => `${i + 1}. ${tag(links, d)} · ${d.points} pts`)];
  if (standingsUrl) lines.push('', `[Standings${afterRound != null ? ` after round ${afterRound}` : ''}](<${standingsUrl}>)`);
  return lines.join('\n');
}

/**
 * Pure. The welcome posted ahead of the results when the event brought
 * anyone into good company (`welcome`, see resultSummary): one line, roles.js
 * welcomeMessage. Null when nobody did.
 */
export const welcomePost = ({ welcome = [], roleId = DISCORD_GOOD_COMPANY_ROLE_ID, links = new Map() }) => (welcome.length ? welcomeMessage({ added: welcome, roleId, links }) : null);

/**
 * The summary of a stored event for its message: { race, url, results,
 * standingsUrl, welcome, roleId, afterRound, links }. `results` are the
 * event's drivers in the round's overall order with their points;
 * `standingsUrl` the championship's standings page, null when the event has
 * none (a single session or special event); `welcome` the
 * drivers who entered good company with the event, as its season stood after
 * it (so an event posted again later reads as it did at the time), empty when
 * nobody did or the event falls in no season; `links` the drivers' Discord
 * user ids by custId (loaded unless given). Null when there is no such event.
 */
export async function resultSummary(id, { origin = SITE_ORIGIN, links = null, roleId = DISCORD_GOOD_COMPANY_ROLE_ID } = {}) {
  const ev = await resultEvent(id);
  if (!ev) return null;
  const series = ev.kind === 'round' && ev.seriesSlug ? await getSeries(ev.seriesSlug) : null;
  const [known, season] = await Promise.all([links ?? loadLinks(), ev.season ? resultsIndex(ev.season) : null]);
  return {
    race: raceLine(ev, series),
    url: `${origin}/results/${encodeURIComponent(ev.id)}`,
    results: resultOrder(ev.sub),
    standingsUrl: series ? `${origin}/standings?series=${encodeURIComponent(series.slug)}` : null,
    welcome: season ? enteredGoodCompany(season.events, ev.id)?.entered ?? [] : [],
    roleId,
    afterRound: series ? ev.round ?? null : null,
    links: known,
  };
}

export const discordConfigured = () => !!DISCORD_WEBHOOK_URL;

/**
 * Post a stored event to Discord: the welcome first, when the event brought
 * anyone into good company, then the results. Each post lets through only
 * the mentions it makes. Returns { posted: true, welcome, text }, `welcome`
 * the welcome's text or null when there was none; throws when a send fails
 * (the welcome may then have gone without the results), when there is no
 * such event, or when no webhook is configured.
 */
export async function postResultToDiscord(id, { webhookUrl = DISCORD_WEBHOOK_URL, origin = SITE_ORIGIN, send = sendMessage, load = resultSummary } = {}) {
  if (!webhookUrl) throw new Error('DISCORD_WEBHOOK_URL is not set');
  const summary = await load(id, { origin });
  if (!summary) throw new Error(`no such event: ${id}`);
  const post = (text) => send(webhookUrl, text, { users: mentionedUsers(text), roles: mentionedRoles(text) });
  const welcome = welcomePost(summary);
  if (welcome) await post(welcome);
  const text = resultMessage(summary);
  await post(text);
  return { posted: true, welcome, text };
}

// The "Good Company" role (https://analogracingclub.com/concept/good-company) on the club's Discord, kept in step with the
// season's incident rates after every upload (and on demand from the admin
// page): a driver who has completed two or more of the season's events (a
// championship round, single session or special event alike: a lap or more)
// and whose incidents per corner across them is under the median of those
// drivers' rates is in good company; everyone else is not. The role is
// added to the members who should have it and taken from those who should
// not, so the role's list is the rule's list.
//
// Who a driver is on Discord: the server member the admin has linked them to
// (graph/discord-members, see loadLinks and setLink). The admin links them
// on the accounts page, where suggestLinks proposes a member for each
// unlinked driver by name; only an approved link counts, so the role is
// never given on a guess. A driver in good company with no link is reported.
//
// The sync itself posts nothing. The drivers who entered good company with
// an event are welcomed in a post of its own ahead of that event's results
// (index.js, see enteredGoodCompany and welcomeMessage here), as the season
// stood after it.
//
// The bot needs the Manage Roles permission, its own role above "Good
// Company" in the server's role list, and the Server Members intent (the
// members list is withheld without it). DISCORD_BOT_TOKEN, DISCORD_GUILD_ID
// and DISCORD_GOOD_COMPANY_ROLE_ID must all be set; with any empty nothing
// is changed and the caller is told so.
import { loadLinks, tag } from './links.js';
import { DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, DISCORD_GOOD_COMPANY_ROLE_ID, SITE_ORIGIN } from '../config.js';
import { listDrivers } from '../api/queries.js';
import { listSeasons } from '../season.js';
import { pickStakeSeason } from '../home.js';
import { resultsIndex } from '../results.js';
import { driverName } from '../../format.js';
import { eventTally, countedCorners, levelsBelowMedian, MIN_RACES } from '../../stake-rules.js';
import { API } from './events.js';

export const rolesConfigured = () => Boolean(DISCORD_BOT_TOKEN && DISCORD_GUILD_ID && DISCORD_GOOD_COMPANY_ROLE_ID);

// ---- The rule ---------------------------------------------------------------

/**
 * Pure. Who is in good company, from a season's events (resultsIndex's, any
 * kind): every driver's events completed (a lap or more) and their incidents
 * per corner across those with a corner count on file; of the drivers with
 * `min` or more completed and a rate, the ones under the median rate.
 *   { members: [{ custId, name, ipc, races }], rated: [the same for every driver with min races and a rate] }
 * both lowest rate first.
 */
export function goodCompany(events, { min = MIN_RACES } = {}) {
  const acc = new Map();
  for (const e of events) {
    const sub = e.sub ?? e;
    const cpl = countedCorners(sub?.track);
    const names = new Map();
    for (const s of sub?.simsessions ?? []) for (const r of s.results ?? []) if (!names.has(r.custId)) names.set(r.custId, r.displayName);
    for (const [custId, t] of eventTally(sub)) {
      if (!(t.laps > 0)) continue;
      const a = acc.get(custId) ?? { custId, name: driverName(names.get(custId) ?? `#${custId}`), races: 0, incidents: 0, corners: 0 };
      a.races += 1;
      if (cpl != null) { a.incidents += t.incidents; a.corners += t.laps * cpl; }
      a.name = driverName(names.get(custId) ?? a.name);
      acc.set(custId, a);
    }
  }
  const rated = [...acc.values()].filter((a) => a.races >= min && a.corners > 0)
    .map((a) => ({ custId: a.custId, name: a.name, ipc: a.incidents / a.corners, races: a.races }))
    .sort((a, b) => a.ipc - b.ipc || a.name.localeCompare(b.name));
  const under = levelsBelowMedian(new Map(rated.map((a) => [a.custId, a.ipc])));
  return { members: rated.filter((a) => under[a.custId] != null), rated };
}

// ---- Who a driver is on Discord ---------------------------------------------

/** A name as it is compared: lowercase, accents and anything but letters and digits dropped. */
export const normName = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** The words of a name, normalized: "Jean-Luc O'Neil" is ["jeanluc", "oneil"]. */
const words = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** A member's names on the server, as the admin sees them: nickname, display name, username. */
const memberNames = (m) => [...new Set([m.nick, m.user?.global_name, m.user?.username].filter(Boolean))];

/**
 * Pure. The drivers' server members, by the links the admin has approved
 * (`links`, custId → user id). A link to someone no longer in the server
 * gives nothing. Map custId → member.
 */
export function linkedMembers(drivers, members, links) {
  const byId = new Map(members.map((m) => [String(m.user?.id), m]));
  const out = new Map();
  for (const d of drivers) {
    const m = links.get(d.custId) ? byId.get(String(links.get(d.custId))) : null;
    if (m) out.set(d.custId, m);
  }
  return out;
}

/**
 * Pure. How well a member's name fits a driver's: 'exact' when one of their
 * names is the driver's name; 'strong' when every word of the shorter name
 * is in the longer (a middle name or initial aside); 'likely' when the last
 * name matches and the first begins the same; null otherwise.
 */
export function nameFit(driver, member) {
  const dn = normName(driver);
  const dw = words(driver);
  let best = null;
  const rank = { exact: 3, strong: 2, likely: 1 };
  for (const name of memberNames(member)) {
    let fit = null;
    if (normName(name) === dn) fit = 'exact';
    else {
      const mw = words(name);
      const [short, long] = dw.length <= mw.length ? [dw, mw] : [mw, dw];
      if (short.length && short.every((w) => long.includes(w)) && (short.length > 1 || long.length === 1)) fit = 'strong';
      else if (dw.length > 1 && mw.length > 1 && dw.at(-1) === mw.at(-1) && dw[0][0] === mw[0][0]) fit = 'likely';
    }
    if (fit && (!best || rank[fit] > rank[best])) best = fit;
  }
  return best;
}

/**
 * Pure. A member proposed for each driver with no approved link: the best
 * fit by name (see nameFit), or none when nobody fits or two members fit as
 * well. Members already linked to another driver are not proposed. Map
 * custId → { member, fit }.
 */
export function suggestLinks(drivers, members, links = new Map()) {
  const taken = new Set([...links.values()].map(String));
  const free = members.filter((m) => !taken.has(String(m.user?.id)));
  const rank = { exact: 3, strong: 2, likely: 1 };
  const out = new Map();
  for (const d of drivers) {
    if (links.get(d.custId)) continue;
    const name = driverName(d.displayName);
    let best = null, tie = false;
    for (const m of free) {
      const fit = nameFit(name, m);
      if (!fit) continue;
      if (!best || rank[fit] > rank[best.fit]) { best = { member: m, fit }; tie = false; }
      else if (rank[fit] === rank[best.fit]) tie = true;
    }
    if (best && !tie) out.set(d.custId, best);
  }
  return out;
}

/**
 * Pure. What to change so the role's members are exactly the drivers who
 * should hold it: `should` are custIds, `matched` custId → member (see
 * linkedMembers). Returns { add: [member], remove: [member], unmatched:
 * [custId] } — the drivers who should hold it but are matched to nobody.
 */
export function planRoleChanges({ should, matched, members, roleId }) {
  const keep = new Set();
  const add = [];
  const unmatched = [];
  for (const custId of should) {
    const m = matched.get(custId);
    if (!m) { unmatched.push(custId); continue; }
    keep.add(String(m.user.id));
    if (!(m.roles ?? []).includes(String(roleId))) add.push(m);
  }
  const remove = members.filter((m) => (m.roles ?? []).includes(String(roleId)) && !keep.has(String(m.user.id)));
  return { add, remove, unmatched };
}

/**
 * Pure. The line that welcomes drivers into good company, posted ahead of the
 * results of the event they entered with (index.js): who, tagged when `links`
 * (custId → Discord user id) knows them, else named; the role, tagged
 * (`<@&id>`, so it reads as the role and reaches those who hold it; bold text
 * when no role id is on hand); and what the role says of them (not how it is
 * worked out). No count, rate or link: the stake page has those, and here
 * they read as a scoreboard. `added` are the drivers ({ custId, name }),
 * lowest rate first.
 */
export function welcomeMessage({ added, roleId = DISCORD_GOOD_COMPANY_ROLE_ID, links = new Map() }) {
  const who = added.map((d) => tag(links, d));
  const list = who.length === 1 ? who[0] : who.length === 2 ? `${who[0]} and ${who[1]}` : `${who.slice(0, -1).join(', ')} and ${who.at(-1)}`;
  const role = roleId ? `<@&${roleId}>` : '**Good Company**';
  return `Welcome ${list} to ${role}: clean, fair and good to share a track with.`;
}

/**
 * Pure. Who entered good company with an event: in good company over the
 * season's events up to and including it (by start time), and not over the
 * events before it. `events` are the season's (resultsIndex's, any kind).
 *   { entered: [{ custId, name, ipc, races }], members, rated }
 * `members` and `rated` as goodCompany gives them, as of the event; `entered`
 * lowest rate first. Null when the event is not among `events`.
 */
export function enteredGoodCompany(events, eventId, opts) {
  const ordered = [...events].sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? '') || String(a.id).localeCompare(String(b.id)));
  const at = ordered.findIndex((e) => String(e.id) === String(eventId));
  if (at < 0) return null;
  const before = new Set(goodCompany(ordered.slice(0, at), opts).members.map((m) => m.custId));
  const now = goodCompany(ordered.slice(0, at + 1), opts);
  return { entered: now.members.filter((m) => !before.has(m.custId)), members: now.members, rated: now.rated };
}

// The Discord user ids the admin has entered live in links.js; re-exported for those who reach them here.
export { loadLinks, setLink } from './links.js';

// ---- Discord ----------------------------------------------------------------

const headers = (token) => ({ Authorization: `Bot ${token}`, 'User-Agent': `DiscordBot (${SITE_ORIGIN}, 1.0)`, Accept: 'application/json' });

/** One request to Discord, waited out and tried again when it is rate limited. */
async function discordFetch(path, { method = 'GET', token = DISCORD_BOT_TOKEN, reason = null, fetch: f = fetch, tries = 4 } = {}) {
  for (let i = 0; ; i++) {
    const res = await f(`${API}${path}`, { method, headers: { ...headers(token), ...(reason ? { 'X-Audit-Log-Reason': encodeURIComponent(reason) } : {}) }, signal: AbortSignal.timeout(15_000) });
    if (res.status === 429 && i < tries) {
      const body = await res.json().catch(() => ({}));
      await new Promise((r) => setTimeout(r, Math.ceil((body.retry_after ?? 1) * 1000) + 100));
      continue;
    }
    if (!res.ok) {
      const hint = res.status === 403 ? ' (does the bot hold Manage Roles, above the role, with the Server Members intent?)' : res.status === 401 ? ' (is the token right?)' : '';
      throw new Error(`Discord ${res.status} on ${method} ${path}${hint}`);
    }
    return res.status === 204 ? null : res.json();
  }
}

/** Every member of the server, a page of a thousand at a time. */
export async function fetchGuildMembers({ guildId = DISCORD_GUILD_ID, ...opts } = {}) {
  const out = [];
  let after = '0';
  for (;;) {
    const page = await discordFetch(`/guilds/${encodeURIComponent(guildId)}/members?limit=1000&after=${after}`, opts);
    if (!Array.isArray(page)) throw new Error('Discord members: unexpected response');
    out.push(...page);
    if (page.length < 1000) return out;
    after = page.at(-1).user.id;
  }
}

const memberRole = (method) => ({ userId, roleId = DISCORD_GOOD_COMPANY_ROLE_ID, guildId = DISCORD_GUILD_ID, reason, ...opts }) =>
  discordFetch(`/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`, { method, reason, ...opts });
export const addRole = memberRole('PUT');
export const removeRole = memberRole('DELETE');

/** A member's name as the admin reads it. */
export const memberName = (m) => m.nick || m.user?.global_name || m.user?.username || String(m.user?.id);

/** A member as the accounts page lists them: { id, name, names, bot }. */
export const publicMember = (m) => ({ id: String(m.user?.id), name: memberName(m), names: memberNames(m).join(' · '), bot: Boolean(m.user?.bot) });

/**
 * The server's members and a proposed member for each unlinked driver, for
 * the accounts page: { members: [publicMember], suggestions: { custId: { id, name, fit } } }.
 * Bots are left out. Throws when the bot is not configured or Discord refuses.
 */
export async function memberSuggestions({ token = DISCORD_BOT_TOKEN, guildId = DISCORD_GUILD_ID, members: fetchMembers = fetchGuildMembers } = {}) {
  if (!(token && guildId)) throw new Error('DISCORD_BOT_TOKEN and DISCORD_GUILD_ID are not both set');
  const [drivers, links, guild] = await Promise.all([listDrivers(), loadLinks(), fetchMembers({ token, guildId })]);
  const people = guild.filter((m) => !m.user?.bot);
  const suggestions = {};
  for (const [custId, { member, fit }] of suggestLinks(drivers, people, links)) suggestions[custId] = { id: String(member.user.id), name: memberName(member), fit };
  return { members: people.map(publicMember).sort((a, b) => a.name.localeCompare(b.name)), suggestions };
}

/**
 * Make the role's members the rule's: the season running now (else the most
 * recent to have started). Returns what was done:
 *   { season, members: [name], added: [name], removed: [name], unmatched: [name], rated }
 * `unmatched` are the drivers in good company with no approved link to a
 * member of the server. Nothing is posted: the results post welcomes them.
 * Throws when the bot is not configured or Discord refuses a role change.
 */
export async function syncGoodCompany({ now = new Date(), token = DISCORD_BOT_TOKEN, guildId = DISCORD_GUILD_ID, roleId = DISCORD_GOOD_COMPANY_ROLE_ID, members: fetchMembers = fetchGuildMembers, add = addRole, remove = removeRole } = {}) {
  if (!(token && guildId && roleId)) throw new Error('DISCORD_BOT_TOKEN, DISCORD_GUILD_ID and DISCORD_GOOD_COMPANY_ROLE_ID are not all set');
  const season = pickStakeSeason(await listSeasons(), now);
  if (!season) return { season: null, members: [], added: [], removed: [], unmatched: [], rated: 0 };
  const [{ events }, drivers, links, guild] = await Promise.all([resultsIndex(season.slug), listDrivers(), loadLinks(), fetchMembers({ token, guildId })]);
  const good = goodCompany(events);
  const matched = linkedMembers(drivers, guild, links);
  const plan = planRoleChanges({ should: good.members.map((m) => m.custId), matched, members: guild, roleId });
  const reason = `Good company: under the median incidents per corner in ${season.name}`;
  for (const m of plan.add) await add({ userId: m.user.id, token, guildId, roleId, reason });
  for (const m of plan.remove) await remove({ userId: m.user.id, token, guildId, roleId, reason: `Not in good company for ${season.name}` });
  const nameOf = (custId) => good.members.find((m) => m.custId === custId)?.name ?? String(custId);
  return {
    season: season.name,
    members: good.members.map((m) => m.name),
    added: plan.add.map(memberName), removed: plan.remove.map(memberName),
    unmatched: plan.unmatched.map(nameOf),
    rated: good.rated.length,
  };
}

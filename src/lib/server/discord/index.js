// Discord posts for a race: three pictures to the club's webhook, each a top
// eight as a phone shows it on the site (see render.js) under a title that
// links to the page it is cut from.
//
//   1. the race's overall order (the results page's Overall table),
//   2. the championship standings after it (a league round only: a single
//      session or special event has no standings), and
//   3. the stake of the season it paid into (unless it was left out of stake).
//
// Under each line a chain of conditions adds a sentence when it holds (see
// raceNotes and standingsNotes): the race's hard charger and its cleanest
// driver, and a change of order inside the championship's top three.
//
// Posting happens on upload (src/routes/api/admin/upload) and on demand from
// the admin's stored-results list. The first post goes out at once and the
// rest follow STAGGER_MS apart (five minutes), so the channel is not hit with
// all three at a time: they wait in the discordQueue collection, each as
// { resultId, key, sendAt }, and poller.js sends what is due, so a restart or
// a redeploy in between loses nothing. A post is built afresh when its time
// comes. The webhook URL is DISCORD_WEBHOOK_URL; with it unset nothing is
// sent and the caller is told so.
import { collections } from '../db/index.js';
import { resultEvent } from '../results.js';
import { computeStandings } from '../standings/index.js';
import { computeStake } from '../stake/index.js';
import { resolveEventType } from '../event-types.js';
import { DISCORD_WEBHOOK_URL, SITE_ORIGIN } from '../config.js';
import { driverName, eventTitle, eventMeta, trackName, roundTable, posCell, raceSessions, sessionKindsOf, sessionLabel, realConfig, ordinal } from '../../format.js';
import { eventCleanLevels, eventTally, ipcText, cleanLevel, countedCorners } from '../../stake-rules.js';
import { hardChargers } from '../../badges.js';
import { tableSvg, renderPng } from './render.js';

export const TOP = 8;
/** The gap between one race's posts: five minutes. */
export const STAGGER_MS = 5 * 60_000;
/** How many drivers a note names before it counts the rest. */
const NAMED = 3;
const sessionsText = (n) => `${n} ${n === 1 ? 'session' : 'sessions'}`;
const pct = (v) => (v == null ? '–' : `${v.toFixed(1)}%`);
const move = (v) => (v ? { text: `${v > 0 ? '▲' : '▼'}${Math.abs(v)}`, up: v > 0 } : null);

/**
 * Pure. The race's overall top eight, as a phone shows the results list's
 * table (OverallTable.svelte with its `more` columns dropped): the feature
 * finish (left out when the event is a single race, where the order is the
 * finish), incidents per corner when the layout has a corner count, and the
 * points when the race was scored. `ev` is a results event (see
 * ../results.js indexEvents).
 */
export function overallTable(ev) {
  const sub = ev.sub;
  const all = roundTable(sub);
  const rows = all.slice(0, TOP);
  const singleRace = raceSessions(sub.eventType).length === 1;
  const kinds = sessionKindsOf(sub.eventType).filter((k) => k === 'feature' && !singleRace);
  const scored = all.some((d) => d.total !== 0);
  const clean = eventCleanLevels(sub);
  const tally = eventTally(sub);
  const ipc = (d) => tally.get(d.custId)?.ipc ?? null;
  const hasIpc = rows.some((d) => ipc(d) != null);
  const columns = [
    { head: 'Pos', width: 44 },
    { head: 'Driver' },
    ...kinds.map((k) => ({ head: sessionLabel(sub.eventType, k), width: 60, align: 'right', kind: k })),
    ...(hasIpc ? [{ head: 'Inc/corner', width: 82, align: 'right' }] : []),
    ...(scored ? [{ head: ev.multiplier > 1 ? `Points ${ev.multiplier}×` : 'Points', width: 66, align: 'right' }] : []),
  ];
  return {
    label: 'Top 8 · Overall',
    title: eventTitle(ev),
    meta: eventMeta(ev),
    columns,
    rows: rows.map((d, i) => ({
      clean: clean[d.custId] ?? 0,
      cells: [
        { text: String(i + 1), style: 'pos' },
        { text: driverName(d.name), style: 'drv' },
        ...kinds.map((k) => ({ text: posCell(d[k]), style: d[k]?.finish ? 'num' : 'muted' })),
        ...(hasIpc ? [{ text: ipcText(ipc(d)), style: ipc(d) == null ? 'muted' : 'inc' }] : []),
        ...(scored ? [{ text: String(d.total * (ev.multiplier ?? 1)), style: 'total' }] : []),
      ],
    })),
  };
}

/**
 * Pure. The championship's top eight after the round, as a phone shows the
 * standings page: position and movement, driver, the rate and the total.
 * `standings` is computeStandings' result, `series` the series doc.
 */
export function standingsTable(standings, series, { afterRound = null, title = null } = {}) {
  const rows = standings.standings.slice(0, TOP);
  const hasIpc = standings.standings.some((x) => x.ipc != null);
  const columns = [
    { head: 'Pos', width: 60 },
    { head: 'Driver' },
    ...(hasIpc ? [{ head: 'Inc/corner', width: 86, align: 'right' }] : []),
    { head: 'Total', width: 64, align: 'right' },
  ];
  const latest = standings.latest;
  const meta = [
    afterRound != null ? `After Round ${afterRound}` : latest?.round != null ? `After Round ${latest.round}` : null,
    latest?.track ? [latest.track.name, realConfig(latest.track.config)].filter(Boolean).join(' — ') : null,
  ].filter(Boolean).join(' · ');
  return {
    label: 'Top 8 · Standings',
    title: title ?? series?.name ?? 'Standings',
    meta,
    columns,
    rows: rows.map((x, i) => ({
      clean: standings.clean?.[x.custId] ?? 0,
      cells: [
        { text: String(i + 1), style: 'pos', chg: move(x.change) },
        { text: driverName(x.displayName), style: 'drvd' },
        ...(hasIpc ? [{ text: ipcText(x.ipc), style: x.ipc == null ? 'muted' : 'incd' }] : []),
        { text: String(x.total), style: 'total' },
      ],
    })),
  };
}

/**
 * Pure. The season's top eight on stake, as a phone shows the stake page:
 * position and movement, driver, the rate and the stake, a provisional
 * driver's in the muted italic. `stake` is computeStake's result.
 */
export function stakeTable(stake) {
  const rows = stake.drivers.slice(0, TOP);
  return {
    label: 'Top 8 · Stake',
    title: stake.season ? `${stake.season.name} Season` : 'Stake',
    meta: `After ${sessionsText(stake.steps.length)} · ${stake.pool} points paid`,
    columns: [
      { head: 'Pos', width: 60 },
      { head: 'Driver' },
      { head: 'IPC', width: 64, align: 'right' },
      { head: 'Stake', width: 76, align: 'right' },
    ],
    rows: rows.map((x, i) => ({
      clean: cleanLevel(x.multiplier),
      cells: [
        { text: String(i + 1), style: 'pos', chg: move(x.posChange) },
        { text: driverName(x.displayName), style: 'drvd' },
        { text: ipcText(x.ipc), style: x.ipc == null ? 'muted' : 'numd' },
        { text: pct(x.stake), style: x.eligible ? 'total' : 'prov' },
      ],
    })),
  };
}


/** "A", "A and B", "A, B and C", "A, B, C and 2 others". */
export function listNames(names, { named = NAMED } = {}) {
  const xs = names.map((n) => driverName(n));
  if (xs.length <= named + 1) return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
  const rest = xs.length - named;
  return `${xs.slice(0, named).join(', ')} and ${rest} others`;
}

const positions = (n) => `${n} ${n === 1 ? 'position' : 'positions'}`;
const incidentsText = (n) => `${n} ${n === 1 ? 'incident' : 'incidents'}`;
const lapsText = (n) => `${n} ${n === 1 ? 'lap' : 'laps'}`;

/**
 * Pure. The race post's sentences, one per condition that holds, in order:
 *   - the hard charger: whoever gained the most places from the heat grid
 *     (or the feature's grid, with no heat) to the feature finish (see
 *     badges.js hardChargers), every driver tied on it;
 *   - the cleanest driver: the lowest incident rate across the event's races
 *     among drivers who completed a lap, every driver tied on it, as long as
 *     not everyone is tied. Per corner when the layout has a corner count,
 *     else incidents over laps.
 * `ev` is a results event (see ../results.js indexEvents).
 */
export function raceNotes(ev) {
  const sub = ev.sub;
  const notes = [];
  const names = new Map();
  for (const s of sub.simsessions ?? []) for (const r of s.results ?? []) if (!names.has(r.custId)) names.set(r.custId, r.displayName);
  const nameOf = (custId) => names.get(custId) ?? `#${custId}`;

  const chargers = hardChargers(sub);
  if (chargers.length) {
    const who = listNames(chargers.map((c) => nameOf(c.custId)));
    const withHeat = raceSessions(sub.eventType).length > 1 && (sub.simsessions ?? []).some((s) => s.kind === 'sprint');
    const span = withHeat ? 'from the heat grid to the feature finish' : 'from the grid to the finish';
    notes.push(`Hard charger${chargers.length === 1 ? '' : 's'}: ${who}, ${chargers.length === 1 ? 'up' : 'each up'} ${positions(chargers[0].gained)} ${span}.`);
  }

  const cpl = countedCorners(sub.track);
  const ran = [...eventTally(sub)].filter(([, t]) => t.laps > 0);
  if (ran.length > 1) {
    const rate = ([, t]) => t.incidents / (t.laps * (cpl ?? 1));
    const best = Math.min(...ran.map(rate));
    const cleanest = ran.filter((x) => rate(x) === best);
    if (cleanest.length < ran.length) {
      const who = listNames(cleanest.map(([custId]) => nameOf(custId)));
      const [, t] = cleanest[0];
      // Tied drivers can share a rate on different counts: then the rate is what reads.
      const sameCounts = cleanest.every(([, u]) => u.incidents === t.incidents && u.laps === t.laps);
      const how = t.incidents === 0 ? 'without an incident'
        : cpl != null ? `at ${ipcText(best)} incidents per corner`
        : sameCounts ? `with ${incidentsText(t.incidents)} over ${lapsText(t.laps)}`
        : `at ${ipcText(best)} incidents per lap`;
      notes.push(`Cleanest: ${who}, ${how}.`);
    }
  }
  return notes;
}

/**
 * Pure. The standings post's sentences, one per condition that holds:
 *   - the top three changed order: the drivers now inside it who moved (or
 *     are new to the table), and any who dropped out of it, each named with
 *     where they stand. Nothing on the season's first round, when there is
 *     no prior order.
 * `standings` is computeStandings' result, its rows carrying `change`.
 */
export function standingsNotes(standings) {
  const rows = standings.standings ?? [];
  // No row carries a change on the season's first round: nothing to say.
  if (!rows.some((x) => x.change != null)) return [];
  const moves = [];
  rows.forEach((x, i) => {
    const pos = i + 1;
    const was = x.change == null ? null : pos + x.change;
    const inNow = pos <= 3, inBefore = was != null && was <= 3;
    if (was === pos || (!inNow && !inBefore)) return;
    const name = driverName(x.displayName);
    if (!inNow) moves.push(`${name} drops out of the top three to ${ordinal(pos)}`);
    else if (was == null) moves.push(`${name} is new to the top three in ${ordinal(pos)}`);
    else if (pos === 1) moves.push(`${name} takes the lead of the championship from ${ordinal(was)}`);
    else if (was < pos) moves.push(`${name} drops to ${ordinal(pos)}`);
    else moves.push(`${name} climbs to ${ordinal(pos)} from ${ordinal(was)}`);
  });
  if (!moves.length) return [];
  return [`${moves.length === 1 ? moves[0] : `${moves.slice(0, -1).join(', ')} and ${moves.at(-1)}`}.`];
}

/**
 * Pure. The race a post's line names: "round X of Y at Adelaide Street
 * Circuit" for a championship round (just "round X" with no schedule), else
 * "the race at Adelaide Street Circuit". The stake post leaves the round
 * out (`withRound` false): a season's stake spans more than one series.
 */
export function raceLine(ev, series = null, { withRound = true } = {}) {
  const track = trackName(ev.sub) || eventTitle(ev);
  if (!withRound || ev.kind !== 'league' || ev.round == null) return `the race at ${track}`;
  const total = series?.schedule?.length ?? 0;
  return `round ${ev.round}${total >= ev.round ? ` of ${total}` : ''} at ${track}`;
}

/**
 * The three posts for a stored result, in order, each { key, title, link,
 * race, url, table }: the post's line is `link` (Results, Standings or
 * Stake, linked to `url`) for or after `race` (see raceLine), `notes` the
 * sentences under it (see raceNotes, standingsNotes) and `table` a spec for
 * tableSvg; and `skipped`, the ones that do not apply:
 * [{ key, reason }]. Null when there is no such result.
 */
export async function resultPosts(db, id, { origin = SITE_ORIGIN } = {}) {
  const ev = await resultEvent(db, id);
  if (!ev) return null;
  const posts = [];
  const skipped = [];
  // Each post's line reads "Results for round X of Y at <the track>", then
  // "Standings after ..." and "Stake after ...", the first word linked; Y is
  // the rounds on the series' schedule (see raceLine).
  const series = ev.kind === 'league' && ev.seriesSlug ? await collections(db).series.findOne({ slug: ev.seriesSlug }) : null;
  const race = raceLine(ev, series);
  posts.push({ key: 'overall', link: 'Results', race, title: eventTitle(ev), url: `${origin}/results/${encodeURIComponent(id)}`, notes: raceNotes(ev), table: overallTable(ev) });

  if (series) {
    // The standings post is titled by the series' season: "Winter 26/27 Championship".
    const [standings, season] = await Promise.all([
      computeStandings(db, { seriesSlug: ev.seriesSlug }),
      series.season ? collections(db).seasons.findOne({ _id: series.season }) : null,
    ]);
    const title = season ? `${season.name} Championship` : series.name ?? ev.seriesName;
    posts.push({
      key: 'standings', link: 'Standings', race, title,
      url: `${origin}/standings?series=${encodeURIComponent(ev.seriesSlug)}`,
      notes: standingsNotes(standings),
      table: standingsTable(standings, series, { afterRound: ev.round, title }),
    });
  } else {
    skipped.push({ key: 'standings', reason: `a ${ev.kind === 'special' ? 'special event' : 'single session'} has no standings` });
  }

  const seasonSlug = ev.sub.stakeSeason ?? null;
  if (seasonSlug) {
    const stake = await computeStake(db, { seasonSlug });
    if (stake.season) {
      posts.push({ key: 'stake', link: 'Stake', race: raceLine(ev, series, { withRound: false }), title: `${stake.season.name} Season`, url: `${origin}/stake?season=${encodeURIComponent(seasonSlug)}`, notes: [], table: stakeTable(stake) });
    } else skipped.push({ key: 'stake', reason: 'its season is gone' });
  } else {
    skipped.push({ key: 'stake', reason: ev.sub.stakeExcluded ? 'left out of stake' : 'no season covers its date' });
  }
  return { posts, skipped };
}

/** Pure. An embed's description: "Results for round 2 of 8 at Laguna Seca" (the standings and stake read "after"), the first word linked, then each note on its own line. */
export const postDescription = (post) => [`[${post.link}](${post.url}) ${post.key === 'overall' ? 'for' : 'after'} ${post.race}`, ...(post.notes ?? [])].join('\n');

/** One webhook message: the picture attached, under an embed whose title links to the page, over its description (see postDescription). */
async function sendPost(webhookUrl, post, png) {
  const file = `${post.key}.png`;
  const form = new FormData();
  form.append('payload_json', JSON.stringify({
    embeds: [{
      title: post.title, url: post.url, color: 0xf4a102,
      description: postDescription(post),
      image: { url: `attachment://${file}` },
    }],
  }));
  form.append('files[0]', new Blob([png], { type: 'image/png' }), file);
  const res = await fetch(`${webhookUrl}${webhookUrl.includes('?') ? '&' : '?'}wait=true`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`Discord ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/**
 * Post a stored result to Discord: the first post now, the rest queued
 * `stagger` ms apart (STAGGER_MS, five minutes) for sendDue, replacing any
 * of the result's posts still waiting from an earlier call. Returns
 * { posted: [key], scheduled: [{ key, inMinutes }], skipped: [{ key, reason }] };
 * throws when the first send fails or when no webhook is configured. A
 * `stagger` of 0 sends them all in turn and waits. `configured` says whether
 * there is a webhook at all.
 */
export const discordConfigured = () => !!DISCORD_WEBHOOK_URL;
export async function postResultToDiscord(db, id, { webhookUrl = DISCORD_WEBHOOK_URL, origin = SITE_ORIGIN, stagger = STAGGER_MS, send = sendPost, load = resultPosts, now = Date.now() } = {}) {
  if (!webhookUrl) throw new Error('DISCORD_WEBHOOK_URL is not set');
  const bundle = await load(db, id, { origin });
  if (!bundle) throw new Error(`no such result: ${id}`);
  const queue = collections(db).discordQueue;
  await queue.deleteMany({ resultId: id });
  const posted = [];
  const scheduled = [];
  const waiting = [];
  for (const [i, post] of bundle.posts.entries()) {
    if (i === 0 || stagger <= 0) {
      await send(webhookUrl, post, await renderPng(tableSvg(post.table)));
      posted.push(post.key);
      continue;
    }
    const delay = i * stagger;
    waiting.push({ _id: `${id}:${post.key}`, resultId: id, key: post.key, sendAt: new Date(now + delay), queuedAt: new Date(now), attempts: 0 });
    scheduled.push({ key: post.key, inMinutes: Math.round(delay / 60_000) });
  }
  if (waiting.length) await queue.insertMany(waiting);
  return { posted, scheduled, skipped: bundle.skipped };
}

/** A queued post that fails is tried again a minute later, up to this many times, then dropped with a log line. */
export const MAX_ATTEMPTS = 5;
export const RETRY_MS = 60_000;

/**
 * Send every queued post whose time has come, oldest first, each built
 * afresh from the stored result (so the standings are as they stand now) and
 * removed from the queue once sent. One whose result is gone, or that no
 * longer applies, is dropped. Returns the ids sent. Nothing with no webhook.
 */
export async function sendDue(db, { now = Date.now(), webhookUrl = DISCORD_WEBHOOK_URL, origin = SITE_ORIGIN, send = sendPost, load = resultPosts } = {}) {
  if (!webhookUrl) return [];
  const queue = collections(db).discordQueue;
  const due = await queue.find({ sendAt: { $lte: new Date(now) } }).sort({ sendAt: 1 }).toArray();
  const sent = [];
  for (const item of due) {
    try {
      const bundle = await load(db, item.resultId, { origin });
      const post = bundle?.posts.find((p) => p.key === item.key);
      if (!post) {
        await queue.deleteOne({ _id: item._id });
        console.log(`[discord] dropped ${item._id}: ${bundle ? 'no longer applies' : 'no such result'}`);
        continue;
      }
      await send(webhookUrl, post, await renderPng(tableSvg(post.table)));
      await queue.deleteOne({ _id: item._id });
      sent.push(item._id);
    } catch (e) {
      const attempts = (item.attempts ?? 0) + 1;
      if (attempts >= MAX_ATTEMPTS) {
        await queue.deleteOne({ _id: item._id });
        console.error(`[discord] gave up on ${item._id} after ${attempts} tries: ${e.message}`);
      } else {
        await queue.updateOne({ _id: item._id }, { $set: { sendAt: new Date(now + RETRY_MS), attempts } });
        console.error(`[discord] ${item._id} failed (try ${attempts}): ${e.message}`);
      }
    }
  }
  return sent;
}

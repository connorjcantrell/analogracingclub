// The homepage: three cards in a row, the latest race's top five, the
// championship's top five and the stake's top five, with a strip of the
// newest race photos and videos beneath. (The feed it replaced lives on in
// feed.js for /api/feed.)
import { collections } from './db/index.js';
import { listSeries } from './api/queries.js';
import { resultsIndex } from './results.js';
import { computeStandings } from './standings/index.js';
import { computeStake } from './stake/index.js';
import { listSeasons } from './season.js';
import { seasonAt } from '../seasons.js';
import { resolveEventType } from './event-types.js';
import { publicSeries } from './views.js';
import { listVideosPublic } from './videos/index.js';
import { KIND_NAMES, eventTitle, resultsLink } from '../format.js';
import { cleanLevel, eventTally, countedCorners, levelsBelowMedian, WINDOW_RACES, MIN_RACES, CLEANEST_TOP } from '../stake-rules.js';

export const TOP = 5;
export const MEDIA = 10;

/** A race's photo for the page: the one marked featured, else its first upload, else null. */
export const heroOf = (doc) => doc?.featuredImage || doc?.images?.[0]?.url || null;

/** The most recent race the club has run, as the results page shapes it, or null. */
export async function latestResult(db) {
  const { events } = await resultsIndex(db);
  return events[0] ?? null;
}

/**
 * Pure. Which championship the homepage shows: the current season's, once it
 * has run a round; until then the season before's, and so on back. With no
 * season-filed championship raced, the one that raced most recently. Null
 * when no championship has raced at all.
 *   seasons   — every season (any order)
 *   series    — series docs (slug, season, eventType, status)
 *   roundsRun — Map slug → distinct rounds with a result
 *   latest    — Map slug → latest race start time (ISO)
 */
export function pickChampionship({ seasons, series, roundsRun, latest = new Map(), now = new Date() }) {
  const champs = series.filter((s) => resolveEventType(s.eventType).category === 'league');
  const raced = (s) => (roundsRun.get(s.slug) ?? 0) > 0;
  const bySeason = new Map(champs.map((s) => [s.season, s]));
  const newestFirst = [...seasons].sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));
  const current = seasonAt(seasons, now);
  const from = current ? newestFirst.findIndex((s) => s.slug === current.slug) : 0;
  for (const season of newestFirst.slice(from)) {
    const s = bySeason.get(season.slug);
    if (s && raced(s)) return s;
  }
  return champs.filter(raced).sort((a, b) => (latest.get(b.slug) ?? '').localeCompare(latest.get(a.slug) ?? ''))[0] ?? null;
}

/** Distinct rounds with a stored result, per series slug. */
async function roundsRunBySeries(db) {
  const rows = await collections(db).subsessions.aggregate([
    { $match: { seriesSlug: { $ne: null } } },
    { $group: { _id: { s: '$seriesSlug', r: '$round' } } },
    { $group: { _id: '$_id.s', n: { $sum: 1 } } },
  ]).toArray();
  return new Map(rows.map((r) => [r._id, r.n]));
}

/**
 * The championship card: the series, its season, how far through its
 * schedule it is, and its top ten. Null when no championship has raced.
 */
export async function championship(db) {
  const [seasons, series, roundsRun] = await Promise.all([listSeasons(db), listSeries(db), roundsRunBySeries(db)]);
  const s = pickChampionship({ seasons, series, roundsRun });
  if (!s) return null;
  const { standings, clean } = await computeStandings(db, { seriesSlug: s.slug });
  const run = roundsRun.get(s.slug) ?? 0;
  return {
    series: publicSeries(s),
    // The championship's own clean-driving highlight, as the standings page shows it.
    clean,
    seasonName: seasons.find((x) => x.slug === s.season)?.name ?? null,
    roundsRun: run,
    roundsTotal: Math.max(s.schedule?.length ?? 0, run),
    standings: standings.slice(0, TOP).map(({ custId, displayName, total, change, ipc }) => ({ custId, displayName, total, change, ipc })),
  };
}

/**
 * Pure. Which season the stake card (and the stake page) shows: the one
 * running now, else the most recent one that has started, else the newest.
 * Null with no seasons.
 */
export function pickStakeSeason(seasons, now = Date.now()) {
  const t = new Date(now).getTime();
  return seasonAt(seasons, t)
    ?? seasons.find((s) => new Date(s.startsAt).getTime() <= t)
    ?? seasons[0] ?? null;
}

/**
 * The stake card: the season, how many sessions have counted, and the top
 * five on stake, provisional drivers included (the page shows theirs in the
 * muted ink; see src/lib/stake-rules.js MIN_RACES).
 * Null when no season has run a session.
 */
export async function stakeTop(db) {
  const seasons = await listSeasons(db);
  const season = pickStakeSeason(seasons);
  if (!season) return null;
  const st = await computeStake(db, { seasonSlug: season.slug });
  if (!st.steps.length) return null;
  return {
    season: st.season,
    races: st.steps.length,
    // `clean` is the stake page's green for the row: the level of a driver cleaner than the median.
    drivers: st.drivers.slice(0, TOP)
      .map(({ custId, displayName, stake, posChange, multiplier, ipc, eligible }) => ({ custId, displayName, stake, posChange, ipc, eligible, clean: cleanLevel(multiplier) })),
  };
}

/**
 * Pure. The media strip: every race's photo (the featured one, else its
 * first) and every race video, as one list newest first, capped at MEDIA.
 * A photo tile links to its race; a video tile carries its YouTube id.
 */
export function mediaItems({ events, videos }) {
  const photos = events.filter((e) => heroOf(e.sub)).map((e) => ({
    key: `photo:${e.id}`, kind: 'photo', date: e.startTime, image: heroOf(e.sub), href: resultsLink(e.id),
    caption: [e.seriesName ?? KIND_NAMES[e.kind], eventTitle(e)].filter(Boolean).join(' · '),
  }));
  const vids = videos.map((v) => ({
    key: `video:${v.id}`, kind: 'video', id: v.id, date: v.publishedAt, image: v.thumbnail, href: v.url, title: v.title,
    caption: v.event
      ? [v.event.series ?? 'Single session', v.event.round != null ? `Round ${v.event.round}` : v.event.title, v.event.track].filter(Boolean).join(' · ')
      : v.title,
  }));
  const at = (m) => new Date(m.date ?? NaN).getTime();
  return [...photos, ...vids].filter((m) => !Number.isNaN(at(m))).sort((a, b) => at(b) - at(a)).slice(0, MEDIA)
    .map((m) => ({ ...m, date: new Date(m.date).toISOString() }));
}

/**
 * Pure. The club's incidents per corner, race by race, on the stake rule's
 * window: after each race, every incident the field picked up over every
 * corner it took (laps times the layout's corners per lap) across the club's
 * last WINDOW_RACES races, so the figure is on the same footing as the
 * cleanest-drivers list beside it. `own` is that race's rate alone. Oldest
 * first; a race nobody completed a lap of makes no point, and one with no
 * corner count on file feeds nothing (own is null) but still shows the
 * window's figure. No point until some race in the window has a rate.
 *   [{ id, title, date, value, own }]
 */
export function clubRatePoints(events, { window = WINDOW_RACES } = {}) {
  const oldestFirst = [...events].sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''));
  const recent = []; // the window: { incidents, corners } per race, null for one without a rate
  const out = [];
  for (const e of oldestFirst) {
    const cpl = countedCorners(e.sub?.track);
    let incidents = 0, laps = 0;
    for (const t of eventTally(e.sub).values()) { incidents += t.incidents; laps += t.laps; }
    const own = laps > 0 && cpl != null ? { incidents, corners: laps * cpl } : null;
    recent.push(own);
    if (recent.length > window) recent.shift();
    if (!(laps > 0)) continue;
    const rated = recent.filter(Boolean);
    const corners = rated.reduce((n, r) => n + r.corners, 0);
    if (!(corners > 0)) continue;
    out.push({ id: e.id, title: eventTitle(e), date: e.startTime, value: rated.reduce((n, r) => n + r.incidents, 0) / corners, own: own ? own.incidents / own.corners : null });
  }
  return out;
}

/**
 * Pure. The club's cleanest drivers, under the stake rule's window and gate:
 * over the club's last `window` races, each driver's incidents over the
 * corners they took in the ones they ran, lowest first; ties go to the
 * driver who ran more of them, then by name. A driver who ran fewer than
 * `min` of the window's races is provisional and left out, as is one whose
 * races there all lack a corner count. Every ranked driver is listed; `top`
 * says how many the page shows before it is expanded. `level` is the green
 * for the row, against the ranked field's median (see levelsBelowMedian),
 * and `posChange` the places gained since the race before (negative for
 * lost; null for a driver not ranked then). `events` as resultsIndex lists
 * them (any order); `of` is how many races the window held.
 *   { of, top, drivers: [{ custId, displayName, races, incidents, ipc, level, posChange }] }
 */
export function cleanestDrivers(events, { window = WINDOW_RACES, min = MIN_RACES, top = CLEANEST_TOP } = {}) {
  const newestFirst = [...events].sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? ''));
  const now = rankCleanest(newestFirst, { window, min });
  const before = new Map(rankCleanest(newestFirst.slice(1), { window, min }).drivers.map((d, i) => [d.custId, i + 1]));
  return {
    of: now.of, top,
    drivers: now.drivers.map((d, i) => ({ ...d, posChange: before.has(d.custId) ? before.get(d.custId) - (i + 1) : null })),
  };
}

// The ranking itself, over `events` newest first.
function rankCleanest(newestFirst, { window, min }) {
  const recent = newestFirst.slice(0, window);
  const tally = new Map();
  for (const e of recent) {
    const cpl = countedCorners(e.sub?.track);
    const names = new Map((e.sub?.simsessions ?? []).flatMap((s) => (s.results ?? []).map((r) => [r.custId, r.displayName])));
    for (const [custId, t] of eventTally(e.sub)) {
      if (!(t.laps > 0)) continue;
      const d = tally.get(custId) ?? { custId, displayName: names.get(custId), races: 0, incidents: 0, corners: 0 };
      d.races += 1;
      if (cpl != null) { d.incidents += t.incidents; d.corners += t.laps * cpl; }
      tally.set(custId, d);
    }
  }
  const ranked = [...tally.values()].filter((d) => d.races >= min && d.corners > 0)
    .map(({ corners, ...d }) => ({ ...d, ipc: d.incidents / corners }))
    .sort((a, b) => a.ipc - b.ipc || b.races - a.races || (a.displayName ?? '').localeCompare(b.displayName ?? ''));
  const levels = levelsBelowMedian(new Map(ranked.map((d) => [d.custId, d.ipc])));
  return { of: recent.length, drivers: ranked.map((d) => ({ ...d, level: levels[d.custId] ?? 0 })) };
}

/** The club's clean driving from every race on file: the rate per race, and the cleanest drivers now. */
export async function cleanDriving(db) {
  const { events } = await resultsIndex(db);
  return { rates: clubRatePoints(events), cleanest: cleanestDrivers(events) };
}

/** The media strip's items from the database. */
export async function mediaStrip(db) {
  const [{ events }, videos] = await Promise.all([resultsIndex(db), listVideosPublic(db)]);
  return mediaItems({ events, videos });
}

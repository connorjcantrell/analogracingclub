// The homepage: a carousel of the newest race photos, a row of the last
// uploaded race videos, the club's next Discord event (see discord/events.js)
// as a banner, the last uploaded race's top eight, the championship's top
// eight after its last round, and the club's incidents per corner race by race.
// pickStakeSeason serves the stake page. (The feed it replaced lives on in
// feed.js for /api/feed.)
import { collections } from './db/index.js';
import { listSeries } from './api/queries.js';
import { resultsIndex } from './results.js';
import { computeStandings } from './standings/index.js';
import { listSeasons } from './season.js';
import { seasonAt } from '../seasons.js';
import { resolveEventType } from './event-types.js';
import { publicSeries } from './views.js';
import { listVideosPublic } from './videos/index.js';
import { KIND_NAMES, eventTitle, eventMeta, resultsLink, trackName, roundTable, photosOf } from '../format.js';
import { cleanLevel, eventTally, eventCleanLevels, countedCorners, WINDOW_RACES } from '../stake-rules.js';

export const TOP = 8;
/** The carousel: this many of the newest photos. */
export const PHOTOS = 8;
/** The row beneath it: this many of the last uploaded videos. */
export const VIDEOS = 4;

/**
 * The last uploaded race's table: its title and the line beneath as the
 * results page shows them, and its top TOP as the results list orders them
 * (by points; an unscored single session by the deciding race's finish, and
 * `scored` says which), each with their incidents per corner in the race
 * and the results page's green for the row.
 * Null with no race on file.
 */
export async function latestResult(db) {
  const { events } = await resultsIndex(db);
  const ev = events[0];
  if (!ev) return null;
  const tally = eventTally(ev.sub);
  // `clean` is the results page's green for the row: the level of a driver cleaner than the race's median.
  const levels = eventCleanLevels(ev.sub);
  const rows = roundTable(ev.sub).slice(0, TOP).map((r) => ({
    custId: r.custId, name: r.name, total: r.total, finish: r.feature?.finish ?? null, ipc: tally.get(r.custId)?.ipc ?? null, clean: levels[r.custId] ?? 0,
  }));
  return { id: ev.id, title: eventTitle(ev), meta: eventMeta(ev), scored: rows.some((r) => r.total !== 0), rows };
}

/** A race's photo for the page: the one marked featured, else its first upload, else null. */
export const heroOf = (doc) => doc?.featuredImage || doc?.images?.[0]?.url || null;

export { photosOf };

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
 * schedule it is, the round it last ran (the newest to start, by id and
 * track, for the link to its results) and its top eight. Null when no
 * championship has raced.
 */
export async function championship(db) {
  const [seasons, series, roundsRun] = await Promise.all([listSeasons(db), listSeries(db), roundsRunBySeries(db)]);
  const s = pickChampionship({ seasons, series, roundsRun });
  if (!s) return null;
  const [{ standings, clean }, last] = await Promise.all([
    computeStandings(db, { seriesSlug: s.slug }),
    collections(db).subsessions.find({ seriesSlug: s.slug }, { projection: { _id: 1, round: 1, track: 1 }, sort: { startTime: -1, round: -1 }, limit: 1 }).next(),
  ]);
  const run = roundsRun.get(s.slug) ?? 0;
  return {
    series: publicSeries(s),
    // The championship's own clean-driving highlight, as the standings page shows it.
    clean,
    seasonName: seasons.find((x) => x.slug === s.season)?.name ?? null,
    roundsRun: run,
    roundsTotal: Math.max(s.schedule?.length ?? 0, run),
    lastRound: last ? { id: last._id, round: last.round ?? null, track: trackName(last) } : null,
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
 * Pure. The carousel: the PHOTOS newest race photos, newest race first and
 * each race's photos in the order they were uploaded, except that the newest
 * featured photo (the last race to have one marked) leads. Every slide links
 * to its race. `events` is newest first, as resultsIndex lists them.
 */
export function mediaItems({ events, photos = PHOTOS }) {
  const dated = events.filter((e) => !Number.isNaN(new Date(e.startTime ?? NaN).getTime()));
  const out = [];
  const seen = new Set();
  const add = (e, image) => {
    if (!image || seen.has(image)) return;
    seen.add(image);
    const caption = [e.seriesName ?? KIND_NAMES[e.kind], eventTitle(e)].filter(Boolean).join(' · ');
    out.push({ key: `photo:${e.id}:${out.length}`, image, href: resultsLink(e.id), caption, date: new Date(e.startTime).toISOString() });
  };
  const lead = dated.find((e) => e.sub?.featuredImage);
  if (lead) add(lead, lead.sub.featuredImage);
  for (const e of dated) for (const img of e.sub?.images ?? []) add(e, img?.url);
  return out.slice(0, photos);
}

/**
 * Pure. The row under the carousel: the VIDEOS last uploaded race videos,
 * newest first, as the videos page lists them. A video with no publish time
 * is left out.
 */
export function recentVideoItems(videos, { clips = VIDEOS } = {}) {
  const stamp = (v) => new Date(v.publishedAt ?? NaN).getTime();
  return videos.filter((v) => !Number.isNaN(stamp(v))).sort((a, b) => stamp(b) - stamp(a)).slice(0, clips);
}

/**
 * Pure. The club's incidents per corner, race by race, on the stake rule's
 * window: after each race, every incident the field picked up over every
 * corner it took (laps times the layout's corners per lap) across the club's
 * last WINDOW_RACES races, the window the stake rule's clean-driving gate
 * uses. `own` is that race's rate alone. Oldest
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

/** The club's incidents per corner after each race on file (see clubRatePoints). */
export async function clubRate(db) {
  const { events } = await resultsIndex(db);
  return clubRatePoints(events);
}

/** The carousel's slides from the database. */
export async function recentMedia(db) {
  const { events } = await resultsIndex(db);
  return mediaItems({ events });
}

/** The video row from the database. */
export async function recentVideos(db) {
  return recentVideoItems(await listVideosPublic(db));
}

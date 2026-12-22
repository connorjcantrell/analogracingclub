import { listSeries, getSeries } from './api/queries.js';
import { KIND_NAMES } from '../format.js';
import { listSeasons, publicSeason } from './season.js';
import { seasonAt } from '../seasons.js';
import { withEventType } from './views.js';
import { resolveEventType } from './event-types.js';
import { snapshot } from './read/index.js';
import { videosByEvent } from './videos/index.js';

// The results page: every race the club has run, newest first, whatever
// season or championship it belongs to. A season narrows the list; within it
// the page lets the reader hide any of the three kinds of event.
//
// The page's ids for the three kinds are the old code's: `league` is a
// championship round, `single` a single session and `special` a special event.
export const KINDS = Object.entries(KIND_NAMES).map(([id, name]) => ({ id, label: `${name}s` }));

export const kindOf = (doc, series) => (series ? 'league' : resolveEventType(doc.eventType).category === 'special' ? 'special' : 'single');

// Newest first. startTime is ISO-8601, so string order is chronological.
const newestFirst = (a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? '') || String(b.id).localeCompare(String(a.id));

/**
 * Pure. Shape events into the page's list, filed to the season their start
 * time falls in, and list the scheduled rounds still to come.
 *   events   — [{ id, kind, season, seriesSlug, seriesName, round, multiplier,
 *               qualifyingPlaces, startTime, sub }], newest first
 *   upcoming — [{ seriesSlug, seriesName, season, round, track, date }]
 */
export function indexEvents({ docs, series = [], seasons = [], videos = new Map() }) {
  const bySlug = new Map(series.map((s) => [s.slug, s]));
  const run = new Set();
  const events = docs.map((d) => {
    const s = d.seriesSlug ? bySlug.get(d.seriesSlug) ?? null : null;
    const sched = s?.schedule?.find((r) => r.round === d.round) ?? null;
    if (s && d.round != null) run.add(`${s.slug}:${d.round}`);
    return {
      id: d._id,
      kind: kindOf(d, s),
      season: seasonAt(seasons, d.startTime ?? NaN)?.slug ?? null,
      seriesSlug: s?.slug ?? null, seriesName: s?.name ?? null,
      round: s ? d.round ?? null : null,
      multiplier: sched?.multiplier ?? 1,
      qualifyingPlaces: s ? s.qualifyingPlaces ?? 0 : 0,
      startTime: d.startTime ?? null,
      sub: { ...withEventType(d, s?.eventType), videos: videos.get(d._id) ?? [] },
    };
  }).sort(newestFirst);
  const upcoming = [];
  for (const s of series) {
    for (const r of s.schedule ?? []) {
      if (run.has(`${s.slug}:${r.round}`)) continue;
      upcoming.push({ seriesSlug: s.slug, seriesName: s.name, season: s.season ?? null, round: r.round, track: r.track ?? null, date: r.date ?? null });
    }
  }
  return { events, upcoming };
}

/** The stake season an event's clean checks are read from (see ./stake cleanDriverIds): the one it is filed to, else the season its date falls in. */
export const stakeSeasonOf = (ev) => ev.sub?.stakeSeason ?? ev.season ?? null;

/** The page's data: seasons for the picker, and the events of `seasonSlug` (every event when null or unknown). */
export async function resultsIndex(seasonSlug = null) {
  const [{ docs }, series, seasons, videos] = await Promise.all([snapshot(), listSeries(), listSeasons(), videosByEvent()]);
  const season = seasons.some((s) => s.slug === seasonSlug) ? seasonSlug : null;
  const all = indexEvents({ docs, series, seasons, videos });
  return {
    seasons: seasons.map(publicSeason),
    season,
    kinds: KINDS,
    events: season ? all.events.filter((e) => e.season === season) : all.events,
    upcoming: season ? all.upcoming.filter((r) => r.season === season) : all.upcoming,
  };
}

/**
 * Pure. A championship round's neighbours: the round run before it and the
 * one after, each as { id, round, track }, or null at either end.
 */
export function roundNeighbours(docs, id) {
  const byRound = (a, b) => (a.round ?? 0) - (b.round ?? 0) || (a.startTime ?? '').localeCompare(b.startTime ?? '');
  const sorted = [...docs].sort(byRound);
  const i = sorted.findIndex((d) => d._id === id);
  const pick = (d) => (d ? { id: d._id, round: d.round ?? null, track: d.track ?? null } : null);
  return { prev: i > 0 ? pick(sorted[i - 1]) : null, next: i >= 0 ? pick(sorted[i + 1]) : null };
}

/** An event's id from the address the page was asked for. Older links carry the championship first ("fall-2026:88714493"). */
export const eventIdOf = (param) => String(param ?? '').split(':').pop();

/** One event for its own page, or null. A championship round also carries its `prev` and `next` rounds. */
export async function resultEvent(id) {
  const { docs } = await snapshot();
  const doc = docs.find((d) => d._id === String(id));
  if (!doc) return null;
  const [series, seasons, videos] = await Promise.all([doc.seriesSlug ? getSeries(doc.seriesSlug) : null, listSeasons(), videosByEvent()]);
  const { events } = indexEvents({ docs: [doc], series: series ? [series] : [], seasons, videos });
  const ev = events[0];
  const siblings = series ? docs.filter((d) => d.seriesSlug === series.slug) : [];
  const { prev, next } = series ? roundNeighbours(siblings, doc._id) : { prev: null, next: null };
  return { ...ev, seasonName: seasons.find((s) => s.slug === ev.season)?.name ?? null, prev, next };
}

/** The event an older link names (?event=<id>, or ?series=&round=), or null. */
export async function legacyEventId(url) {
  const q = url.searchParams;
  const { docs } = await snapshot();
  if (q.get('event')) return docs.find((d) => d._id === eventIdOf(q.get('event')))?._id ?? null;
  const round = Number(q.get('round'));
  if (!q.get('series') || !Number.isInteger(round)) return null;
  return docs.find((d) => d.seriesSlug === q.get('series') && d.round === round)?._id ?? null;
}

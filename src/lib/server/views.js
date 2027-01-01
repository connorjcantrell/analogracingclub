// Read models shared by the page loads and the public JSON API: championships
// as the site describes them, an event with its type resolved to a descriptor,
// and a championship's rounds merged with its schedule.
import { getSeries, listSubsessionsFull, listSpecialEvents } from './api/queries.js';
import { publicDescriptor } from './event-types.js';
import { snapshot } from './read/index.js';

export const publicSeries = (s) => {
  const eventType = publicDescriptor(s.eventType);
  return {
    slug: s.slug, name: s.name, status: s.status,
    // Championship status: worked out from the rounds uploaded.
    roundsUploaded: s.roundsUploaded, roundsSpecified: s.roundsSpecified, complete: s.complete,
    eventType, typeLabel: eventType.name,
    format: s.format, formatLabel: s.formatLabel,
    dropCount: s.dropCount ?? 0,
    singleRound: (s.schedule?.length ?? 0) <= 1,
    // How many qualifying places the championship's points format pays: four
    // under the Fast Four format. A format that pays none has no Fast Four,
    // so the site must not invent one.
    qualifyingPlaces: s.qualifyingPlaces ?? 0,
  };
};

// Resolve an event's type id to its descriptor, so the frontend reads the
// type off the event it is showing. The pages show a tab, a column and a
// winner for every session the descriptor lists, so the heat is listed only
// when the event ran one: not every event has a heat.
export const withEventType = (doc, containerType = null) => {
  const type = publicDescriptor(containerType ?? doc.eventType);
  const hasHeat = (doc.simsessions ?? []).some((s) => s.kind === 'sprint');
  let sessions = type.sessions.filter((s) => s.kind !== 'sprint' || hasHeat);
  if (hasHeat && !sessions.some((s) => s.kind === 'sprint')) {
    const at = sessions.findIndex((s) => s.kind === 'feature');
    sessions = [...sessions.slice(0, at < 0 ? sessions.length : at), { kind: 'sprint', label: 'Heat Race' }, ...sessions.slice(at < 0 ? sessions.length : at)];
  }
  return { ...doc, eventType: { ...type, sessions } };
};

// A championship's rounds: its schedule merged with the event uploaded for each round.
export async function seriesRounds(s) {
  const docs = await listSubsessionsFull({ seriesSlug: s.slug });
  const byRound = new Map();
  for (const r of s.schedule ?? []) byRound.set(r.round, { round: r.round, track: r.track, date: r.date, multiplier: r.multiplier ?? 1, subsessions: [] });
  for (const d of docs) {
    const key = d.round ?? d._id;
    if (!byRound.has(key)) byRound.set(key, { round: key, track: null, date: null, multiplier: 1, subsessions: [] });
    byRound.get(key).subsessions.push({ ...withEventType(d, s.eventType), videos: [] });
  }
  return [...byRound.values()].sort((a, b) => a.round - b.round);
}

// Single sessions and special events, shaped like a championship's rounds so
// the same machinery can render them (each event is its own row).
export async function specialEventsView() {
  const docs = await listSpecialEvents();
  return {
    series: { name: 'Single Sessions', typeLabel: 'Single Sessions', special: true, singleRound: true },
    rounds: docs.map((d) => ({ round: null, track: null, date: null, multiplier: 1, subsessions: [{ ...withEventType(d), videos: [] }] })),
  };
}

// Results view for a championship slug, or the one-off events for SPECIAL.
export const SPECIAL_SLUG = '__special__';
export async function resultsView(slug) {
  if (slug === SPECIAL_SLUG) return specialEventsView();
  const s = slug ? await getSeries(slug) : null;
  if (!s) return null;
  return { series: publicSeries(s), rounds: await seriesRounds(s) };
}

// The most recently run event, championship round or one-off, for the homepage.
export async function latestEvent() {
  const { docs } = await snapshot();
  const doc = [...docs].sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? ''))[0];
  if (!doc) return null;
  const s = doc.seriesSlug ? await getSeries(doc.seriesSlug) : null;
  return { series: s ? publicSeries(s) : null, subsession: withEventType(doc, s?.eventType) };
}

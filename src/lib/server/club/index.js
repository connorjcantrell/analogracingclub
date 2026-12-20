// The club graph: what the club itself enters. Seasons, championships with
// their schedules, and what each uploaded event is (a championship round, a
// single session or a special event).
//
// Reading is pure: readClub() turns the graph's triples into plain objects.
// Each writer replaces one thing's triples and leaves the rest alone.
import { graph, rewrite } from '../graph/index.js';
import { graphs, ids, arc, index, triple, ref, int, str, bool, dateTime, tail, RDF_TYPE, RDFS_LABEL } from '../graph/terms.js';

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const slugify = (name) => String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** What an event can be. The values are the concept graph's own names. */
export const EVENT_KINDS = { round: 'championship-round', single: 'single-session', special: 'special-event' };
const KIND_CLASS = { 'championship-round': 'ChampionshipRound', 'single-session': 'SingleSession', 'special-event': 'SpecialEvent' };

// --- triples for one thing -----------------------------------------------

export function seasonTriples({ slug, name, startsAt, endsAt = null }) {
  const s = ids.season(slug);
  const out = [triple(s, RDF_TYPE, ref(arc('Season'))), triple(s, RDFS_LABEL, str(name)), triple(s, arc('windowStart'), dateTime(startsAt))];
  if (endsAt) out.push(triple(s, arc('windowEnd'), dateTime(endsAt)));
  return out;
}

export function championshipTriples({ slug, name, season = null, pointsFormat, droppedRounds = 0, schedule = [] }) {
  const c = ids.championship(slug);
  const out = [
    triple(c, RDF_TYPE, ref(arc('Championship'))), triple(c, RDFS_LABEL, str(name)),
    triple(c, arc('pointsFormat'), ref(pointsFormat)), triple(c, arc('droppedRounds'), int(droppedRounds)),
  ];
  if (season) out.push(triple(c, arc('season'), ref(ids.season(season))));
  for (const r of schedule) {
    const p = ids.plannedRound(slug, r.round);
    out.push(triple(p, RDF_TYPE, ref(arc('PlannedRound'))), triple(p, arc('championship'), ref(c)), triple(p, arc('roundNumber'), int(r.round)));
    if (r.track) out.push(triple(p, arc('plannedTrack'), str(r.track)));
    if (r.date) out.push(triple(p, arc('plannedDate'), str(r.date)));
    if (r.doublePoints) out.push(triple(p, arc('doublePoints'), bool(true)));
  }
  return out;
}

export function eventTriples({ id, kind, championship = null, round = null, name = null, pointsFormat = null, stakeExcluded = false, file = null }) {
  const e = ids.event(id);
  const out = [triple(e, RDF_TYPE, ref(arc(KIND_CLASS[kind]))), triple(e, arc('stakeExcluded'), bool(stakeExcluded))];
  if (kind === EVENT_KINDS.round) out.push(triple(e, arc('championship'), ref(ids.championship(championship))), triple(e, arc('roundNumber'), int(round)));
  else {
    if (name) out.push(triple(e, arc('eventName'), str(name)));
    out.push(triple(e, arc('pointsFormat'), ref(pointsFormat)));
  }
  if (file) out.push(triple(e, arc('eventFile'), ref(file)));
  return out;
}

// --- reading -------------------------------------------------------------

/**
 * The club graph as plain objects. Pure.
 *   seasons        [{ slug, name, startsAt, endsAt }], oldest first (ISO strings)
 *   championships  [{ slug, name, season, pointsFormat, droppedRounds, schedule: [{ round, track, date, doublePoints }] }]
 *   events         Map of event id to { id, kind, championship, round, name, pointsFormat, stakeExcluded, file }
 */
export function readClub(triples) {
  const g = index(triples);
  const seasons = g.typed(arc('Season')).map((s) => ({
    slug: tail(s), name: g.text(s, RDFS_LABEL), startsAt: g.text(s, arc('windowStart')), endsAt: g.text(s, arc('windowEnd')),
  })).sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  const championships = g.typed(arc('Championship')).map((c) => ({
    slug: tail(c), name: g.text(c, RDFS_LABEL), season: tail(g.link(c, arc('season'))) || null,
    pointsFormat: g.link(c, arc('pointsFormat')), droppedRounds: g.number(c, arc('droppedRounds')) ?? 0,
    schedule: g.subjects(arc('championship'), c).filter((p) => g.all(p, RDF_TYPE).some((o) => o.iri === arc('PlannedRound'))).map((p) => ({
      round: g.number(p, arc('roundNumber')), track: g.text(p, arc('plannedTrack')), date: g.text(p, arc('plannedDate')),
      doublePoints: g.flag(p, arc('doublePoints')) === true,
    })).sort((a, b) => a.round - b.round),
  })).sort((a, b) => a.slug.localeCompare(b.slug));
  const events = new Map();
  for (const [kind, cls] of Object.entries(KIND_CLASS)) {
    for (const e of g.typed(arc(cls))) {
      const id = Number(tail(e));
      events.set(id, {
        id, kind, championship: tail(g.link(e, arc('championship'))) || null, round: g.number(e, arc('roundNumber')),
        name: g.text(e, arc('eventName')), pointsFormat: g.link(e, arc('pointsFormat')),
        stakeExcluded: g.flag(e, arc('stakeExcluded')) === true, file: g.link(e, arc('eventFile')),
      });
    }
  }
  return { seasons, championships, events };
}

export const loadClub = async () => readClub(await graph().getGraph(graphs.club));

/**
 * Championship status: where a championship stands, worked out from how many
 * of the rounds it specifies have been uploaded. It is complete when all of
 * them have. The rounds it specifies are the ones on its schedule: an event
 * uploaded as a round the schedule does not have counts in the standings but
 * not here. Pure.
 *   { uploaded, specified, complete }
 */
export function championshipStatus(championship, events) {
  const specified = new Set(championship.schedule.map((r) => r.round));
  const uploaded = new Set();
  for (const e of events.values()) {
    if (e.kind === EVENT_KINDS.round && e.championship === championship.slug && specified.has(e.round)) uploaded.add(e.round);
  }
  return { uploaded: uploaded.size, specified: specified.size, complete: specified.size > 0 && uploaded.size === specified.size };
}

// --- writing -------------------------------------------------------------

// Replace everything said about one thing (and the things under its IRI).
const replace = (iri, triples) => rewrite(graphs.club, (before) => [...before.filter((t) => t.s !== iri && !t.s.startsWith(`${iri}/`)), ...triples]);

export const saveSeason = (season) => replace(ids.season(season.slug), seasonTriples(season));
export const saveChampionship = (championship) => replace(ids.championship(championship.slug), championshipTriples(championship));
export const saveEventFacts = (facts) => replace(ids.event(facts.id), eventTriples(facts));
export const removeEventFacts = (id) => replace(ids.event(id), []);

/** Delete a season. Its championship stays, without a season. */
export const removeSeason = (slug) => rewrite(graphs.club, (before) => {
  const s = ids.season(slug);
  return before.filter((t) => t.s !== s && t.o.iri !== s);
});

/** Delete a championship and its schedule. Its events must be removed first (see ../upload). */
export const removeChampionship = (slug) => replace(ids.championship(slug), []);

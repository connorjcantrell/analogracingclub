// Processing: the club's rules applied to one event's raw graph.
//
// Everything here is pure. readRawEvent() turns the raw graph's triples into
// plain objects; processEvent() classifies each session, names its kind,
// applies the event's points format and returns the triples of the processed
// graph. Nothing in the raw graph is changed.
import { arc, con, index, triple, ref, int, bool, tail } from '../graph/terms.js';
import { RACE_KINDS } from '../points/index.js';

/**
 * The kind of a session, read from iRacing's session type and name: type 5 or
 * a name with QUAL is qualifying; type 6 or a race name is a race, a heat when
 * the name says HEAT or SPRINT and the feature otherwise; a WARMUP is a
 * warmup; anything else is practice.
 */
export function sessionKind({ type, name }) {
  const n = String(name ?? '').toUpperCase();
  if (type === 5 || n.includes('QUAL')) return 'qualifying';
  if (type === 6 || n.includes('HEAT') || n.includes('SPRINT') || n.includes('FEATURE') || n.includes('RACE')) {
    return n.includes('HEAT') || n.includes('SPRINT') ? 'heat' : 'feature';
  }
  return n.includes('WARM') ? 'warmup' : 'practice';
}

/** One event out of its raw graph's triples, as iRacing reported it. Null when the graph holds no event. */
export function readRawEvent(triples) {
  const g = index(triples);
  const event = g.typed(arc('Event'))[0];
  if (!event) return null;
  const layout = g.link(event, arc('layout'));
  const sessions = g.links(event, arc('session')).map((iri) => ({
    iri,
    number: g.number(iri, arc('sessionNumber')),
    type: g.number(iri, arc('sessionType')),
    name: g.text(iri, arc('sessionName')),
    entries: g.links(iri, arc('entry')).map((e) => ({
      iri: e,
      custId: g.number(e, arc('iracingCustomerId')),
      driver: g.link(e, arc('driver')),
      name: g.text(e, arc('driverName')),
      ai: g.flag(e, arc('aiCar')) === true,
      laps: g.number(e, arc('lapsCompleted')),
      finish: g.number(e, arc('finishingPosition')),
      start: g.number(e, arc('startingPosition')),
      incidents: g.number(e, arc('incidents')),
      lapsLed: g.number(e, arc('lapsLed')),
      bestLap: g.number(e, arc('bestLapTime')),
      averageLap: g.number(e, arc('averageLapTime')),
      gap: g.number(e, arc('gap')),
      reasonOut: g.text(e, arc('reasonOut')),
      car: g.text(g.link(e, arc('car')), arc('carName')),
    })),
  })).sort((a, b) => a.number - b.number);
  return {
    iri: event,
    id: g.number(event, arc('iracingId')),
    startTime: g.text(event, arc('startTime')),
    layout: layout && {
      iri: layout, id: g.number(layout, arc('iracingId')), track: g.text(layout, arc('trackName')), name: g.text(layout, arc('layoutName')),
      category: g.text(layout, arc('trackCategory')), cornersPerLap: g.number(layout, arc('cornersPerLap')),
    },
    sessions,
  };
}

// iRacing counts positions from 0 and uses a negative number for "none".
const ranked = (entries, field) => {
  const order = entries.filter((e) => e[field] != null && e[field] >= 0).sort((a, b) => a[field] - b[field] || a.custId - b.custId);
  return new Map(order.map((e, i) => [e.iri, i + 1]));
};

/**
 * Classify one session: AI cars and no-shows (no laps completed) are removed
 * and the remaining drivers ranked again from first, for the finish and for
 * the grid. Gaps are measured again from the top classified finisher, since
 * removing an AI car can remove the original leader.
 * Returns [{ entry, finish, start, gap }], finish order, unranked last.
 */
export function classify(session) {
  const kept = session.entries.filter((e) => e.custId != null && !e.ai && (e.laps ?? 0) > 0);
  const finish = ranked(kept, 'finish'), start = ranked(kept, 'start');
  const rows = kept.map((e) => ({ entry: e, finish: finish.get(e.iri) ?? null, start: start.get(e.iri) ?? null, gap: e.gap != null && e.gap >= 0 ? e.gap : null }));
  const lead = rows.find((r) => r.finish === 1);
  if (lead?.gap) { const base = lead.gap; for (const r of rows) if (r.gap != null) r.gap = Math.max(0, r.gap - base); }
  return rows.sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || a.entry.custId - b.entry.custId);
}

/** What a finishing position pays in a session of this kind under a format, given the session's classified field. */
export function positionPoints(format, kind, finish, field) {
  if (finish == null) return 0;
  if (format.fieldSize?.includes(kind)) return Math.max(0, field - finish + 1);
  return format.tables?.[kind]?.[finish] ?? 0;
}

/**
 * Whether a race's grid was inverted from qualifying: the drivers who ran both
 * sessions, taken in qualifying order, do not start the race in that order.
 * Drivers who sat out either session are ignored, so a missing pole-sitter
 * does not read as an invert, and a race nobody qualified for (or no race at
 * all) is no invert. Both arguments are classified rows.
 */
export function gridInverted(qualifying, race) {
  const start = new Map(race.filter((r) => r.start != null).map((r) => [r.entry.custId, r.start]));
  const starts = qualifying
    .filter((r) => r.finish != null && start.has(r.entry.custId))
    .sort((a, b) => a.finish - b.finish)
    .map((r) => start.get(r.entry.custId));
  return starts.some((s, i) => i > 0 && s < starts[i - 1]);
}

/**
 * Process one event. `raw` is readRawEvent()'s result, `format` the event's
 * points format (see ../points), `season` the IRI of the season its start time
 * falls in, or null.
 * Returns { sessions, triples }: per session its kind and classified rows
 * with `points` (everything the session paid the driver) and `lapLedBonus`
 * (the part of it that is the bonus), and the processed graph's triples. A
 * qualifying session also carries `inverted`: whether the race after it
 * started from an inverted grid.
 */
export function processEvent(raw, { format, season = null }) {
  const sessions = raw.sessions.map((s) => {
    const kind = sessionKind(s);
    const rows = classify(s);
    const field = rows.filter((r) => r.finish != null).length;
    for (const r of rows) { r.points = positionPoints(format, kind, r.finish, field); r.lapLedBonus = 0; }
    return { ...s, kind, rows };
  });
  // Every qualifying session records whether the race after it started from an
  // inverted grid. What that does to the points is the format's to say: a
  // format can define its qualifying table as points for inversion (the Fast
  // Four bank points for the grid places the invert takes from them), and
  // then the table pays only when there was an invert. A format that does not
  // say so pays its qualifying table whatever the grid was.
  sessions.forEach((s, i) => {
    if (s.kind !== 'qualifying') return;
    const next = sessions.slice(i + 1).find((x) => RACE_KINDS.includes(x.kind));
    s.inverted = gridInverted(s.rows, next?.rows ?? []);
    if (!s.inverted && format.forInversion?.includes('qualifying')) for (const r of s.rows) r.points = 0;
  });
  // The lap-led bonus is paid once per event: in the earliest race the driver led.
  if (format.lapLedBonus) {
    const paid = new Set();
    for (const s of sessions) {
      if (!RACE_KINDS.includes(s.kind)) continue;
      for (const r of s.rows) {
        if (!((r.entry.lapsLed ?? 0) > 0) || paid.has(r.entry.custId)) continue;
        paid.add(r.entry.custId);
        r.lapLedBonus = format.lapLedBonus;
        r.points += format.lapLedBonus;
      }
    }
  }
  const triples = [triple(raw.iri, arc('pointsFormat'), ref(format.iri))];
  if (season) triples.push(triple(raw.iri, arc('season'), ref(season)));
  for (const s of sessions) {
    triples.push(triple(s.iri, arc('sessionKind'), ref(con(s.kind))));
    if (s.inverted != null) triples.push(triple(s.iri, arc('gridInverted'), bool(s.inverted)));
    for (const r of s.rows) {
      triples.push(triple(r.entry.iri, arc('points'), int(r.points)));
      if (r.finish != null) triples.push(triple(r.entry.iri, arc('classifiedFinish'), int(r.finish)));
      if (r.start != null) triples.push(triple(r.entry.iri, arc('classifiedStart'), int(r.start)));
      if (r.gap != null) triples.push(triple(r.entry.iri, arc('classifiedGap'), int(r.gap)));
      if (r.lapLedBonus) triples.push(triple(r.entry.iri, arc('lapLedBonus'), int(r.lapLedBonus)));
    }
  }
  return { sessions, triples };
}

/** The drivers who took part in an event (people, not AI cars), with the name each last carried in it. */
export function driversOf(raw) {
  const names = new Map();
  for (const s of raw.sessions) for (const e of s.entries) if (e.custId != null && !e.ai && e.driver) names.set(e.custId, e.name ?? `Driver ${e.custId}`);
  return names;
}

/**
 * One processed event as the pages read it: its sessions with their kinds and
 * classified rows. Built from the raw graph and the processed graph together,
 * so nothing is recomputed. Pure.
 */
export function readProcessedEvent(rawTriples, processedTriples) {
  const raw = readRawEvent(rawTriples);
  if (!raw) return null;
  const p = index(processedTriples);
  const sessions = raw.sessions.map((s) => ({
    ...s,
    kind: tail(p.link(s.iri, arc('sessionKind'))) || null,
    // On a qualifying session: whether the race after it started inverted (null on any other session).
    inverted: p.flag(s.iri, arc('gridInverted')),
    rows: s.entries.filter((e) => p.number(e.iri, arc('points')) != null).map((e) => ({
      entry: e,
      finish: p.number(e.iri, arc('classifiedFinish')),
      start: p.number(e.iri, arc('classifiedStart')),
      gap: p.number(e.iri, arc('classifiedGap')),
      points: p.number(e.iri, arc('points')),
      lapLedBonus: p.number(e.iri, arc('lapLedBonus')) ?? 0,
    })).sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || a.entry.custId - b.entry.custId),
  }));
  return { ...raw, sessions, processed: p.size > 0, season: p.link(raw.iri, arc('season')), pointsFormat: p.link(raw.iri, arc('pointsFormat')) };
}

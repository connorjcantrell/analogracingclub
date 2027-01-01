// Upload: an event file comes in, and the graph learns the event.
//
//   Receive   the admin submits the file and says what the event is
//   Keep      the file goes to the file store unchanged, under its hash
//   Lift      the file becomes RDF exactly as iRacing reported it (raw graph)
//   Classify  the club graph records what the event is
//   Process   the club's rules are applied (processed graph)
//
// The file is kept before anything is lifted, so a failed later step loses
// nothing. Uploading the same event again replaces its graphs.
import { graph, rewrite } from '../graph/index.js';
import { graphs, ids, arc, triple, ref, int, str, RDF_TYPE, tail, index } from '../graph/terms.js';
import { store, BUCKETS } from '../store/index.js';
import { lift, eventOf } from '../lift/index.js';
import { loadClub, saveEventFacts, removeEventFacts, EVENT_KINDS, championshipStatus } from '../club/index.js';
import { listPointsFormats } from '../points/index.js';
import { readRawEvent, processEvent, driversOf } from '../process/event.js';
import { snapshot } from '../read/index.js';
import { seasonAt } from '../../seasons.js';

/** The file record: the graph's description of one stored file. Pure. */
export function fileTriples({ contentHash, bucket, key, mediaType }) {
  const f = ids.file(contentHash);
  return [
    triple(f, RDF_TYPE, ref(arc('EventFile'))), triple(f, arc('contentHash'), str(contentHash)),
    triple(f, arc('bucket'), str(bucket)), triple(f, arc('key'), str(key)), triple(f, arc('mediaType'), str(mediaType)),
  ];
}

/** The points format a single session follows unless another is named: the newest version of Incremental. */
export const defaultSingleFormat = (formats) => formats.filter((f) => f.id.startsWith('incremental/')).sort((a, b) => a.version - b.version).at(-1)?.id ?? null;

/**
 * Read what the admin said the event is, and return the facts to record.
 * What the admin decides is allowed: an upload is refused only when it cannot
 * be carried out (no such championship, no round number, no points format).
 * Anything unusual about it comes back in `notes`, for the admin to read,
 * and is recorded as asked.
 *   what: { kind: 'championship-round', championship, round, stakeExcluded }
 *       | { kind: 'single-session' | 'special-event', name, pointsFormat, stakeExcluded }
 * `pointsFormat` is a format's short id, such as "incremental/v1". A single
 * session with none named follows the Incremental format.
 */
export function checkWhat(what, { club, formats, eventId }) {
  const stakeExcluded = what.stakeExcluded === true;
  if (what.kind === EVENT_KINDS.round) {
    const c = club.championships.find((x) => x.slug === what.championship);
    if (!c) throw new Error(`championship not found: ${what.championship}`);
    if (!Number.isInteger(what.round) || what.round < 1) throw new Error('round must be a whole number from 1');
    const notes = [];
    if (!c.schedule.some((r) => r.round === what.round)) {
      const n = c.schedule.length;
      notes.push(`Round ${what.round} is not on the schedule of ${c.name}, which specifies ${n} round${n === 1 ? '' : 's'}. It counts in the standings and toward stake, and does not change the championship's status.`);
    }
    const others = [...club.events.values()].filter((e) => e.kind === EVENT_KINDS.round && e.championship === c.slug && e.round === what.round && e.id !== eventId).map((e) => e.id);
    if (others.length) notes.push(`Round ${what.round} of ${c.name} now has ${others.length + 1} events: this one and ${others.join(', ')}. The points of each count for the round.`);
    return { facts: { id: eventId, kind: what.kind, championship: c.slug, round: what.round, stakeExcluded }, notes };
  }
  if (what.kind !== EVENT_KINDS.single && what.kind !== EVENT_KINDS.special) throw new Error('say what the event is: a championship round, a single session or a special event');
  // A single session uploaded with no points format named follows the Incremental format (its newest version).
  const named = what.pointsFormat || (what.kind === EVENT_KINDS.single ? defaultSingleFormat(formats) : null);
  const format = formats.find((f) => f.id === named);
  if (!format) throw new Error(`a ${what.kind === EVENT_KINDS.single ? 'single session' : 'special event'} needs a points format: one of ${formats.map((f) => f.id).join(', ')}`);
  return { facts: { id: eventId, kind: what.kind, name: String(what.name ?? '').trim() || null, pointsFormat: format.iri, stakeExcluded }, notes: [] };
}

/** The points format an event follows: its championship's for a round, its own otherwise. */
const formatFor = (facts, { club, formats }) => {
  const iri = facts.kind === EVENT_KINDS.round ? club.championships.find((c) => c.slug === facts.championship)?.pointsFormat : facts.pointsFormat;
  const format = formats.find((f) => f.iri === iri);
  if (!format) throw new Error(`event ${facts.id} has no points format in the graph`);
  return format;
};

/** Process one stored event again from its raw graph. Returns its processed sessions, or null when there is no raw graph. */
export async function processStored(eventId, { club, formats } = {}) {
  club ??= await loadClub();
  formats ??= await listPointsFormats();
  const facts = club.events.get(Number(eventId));
  if (!facts) return null;
  const raw = readRawEvent(await graph().getGraph(graphs.raw(facts.id)));
  if (!raw) return null;
  const season = seasonAt(club.seasons, raw.startTime ?? NaN);
  const out = processEvent(raw, { format: formatFor(facts, { club, formats }), season: season ? ids.season(season.slug) : null });
  await graph().putGraph(graphs.processed(facts.id), out.triples);
  return { raw, season: season?.slug ?? null, ...out };
}

/** Process every stored event again: after a season moves, or a championship changes its format. */
export async function reprocessAll() {
  const [club, formats] = await Promise.all([loadClub(), listPointsFormats()]);
  let processed = 0;
  for (const id of club.events.keys()) if (await processStored(id, { club, formats })) processed += 1;
  return { processed };
}

/**
 * The driver registry: one record per driver, with their current name, taken
 * from the most recent event they are in. A driver stays once added.
 */
export async function syncDriverRegistry() {
  const { events } = await snapshot();
  const latest = new Map();
  for (const ev of events) {
    for (const s of ev.sessions) for (const e of s.entries) {
      if (e.custId == null || !e.driver) continue;
      const cur = latest.get(e.custId);
      if (!cur || (ev.startTime ?? '') >= cur.at) latest.set(e.custId, { name: e.name ?? `Driver ${e.custId}`, at: ev.startTime ?? '' });
    }
  }
  await rewrite(graphs.drivers, (before) => {
    const out = before.filter((t) => !latest.has(Number(tail(t.s))));
    for (const [custId, { name }] of latest) {
      const d = ids.driver(custId);
      out.push(triple(d, RDF_TYPE, ref(arc('Driver'))), triple(d, arc('iracingCustomerId'), int(custId)), triple(d, arc('driverName'), str(name)));
    }
    return out;
  });
  return latest.size;
}

/**
 * Upload one event file. `bytes` is the file as submitted (a Buffer or
 * string); `what` says what the event is (see checkWhat).
 * Returns the summary the admin page shows, with any `notes` about the upload.
 */
export async function uploadEvent(bytes, what) {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  let parsed;
  try { parsed = JSON.parse(buffer.toString('utf8')); } catch (e) { throw new Error(`not JSON: ${e.message}`); }
  const eventId = eventOf(parsed).subsession_id;
  const [club, formats] = await Promise.all([loadClub(), listPointsFormats()]);
  const { facts, notes } = checkWhat(what, { club, formats, eventId });

  // Keep.
  const file = await store().keep(BUCKETS.events, buffer, { ext: 'json', mediaType: 'application/json' });
  const fileIri = ids.file(file.contentHash);
  await rewrite(graphs.files, (before) => [...before.filter((t) => t.s !== fileIri), ...fileTriples(file)]);
  // Lift.
  const { triples } = await lift(parsed);
  await graph().putGraph(graphs.raw(eventId), `${triples.join('\n')}\n`);
  // Classify.
  await saveEventFacts({ ...facts, file: fileIri });
  // Process.
  const done = await processStored(eventId, { formats });
  await syncDriverRegistry();
  const drivers = driversOf(done.raw).size;
  const results = done.sessions.reduce((n, s) => n + s.rows.length, 0);
  return { eventId, subsessionId: String(eventId), drivers, results, track: done.raw.layout?.track ?? null, season: done.season, stakeSeason: facts.stakeExcluded ? null : done.season, file: file.key, notes };
}

/** Remove an event from the graph: its facts and both of its graphs. The stored file stays. */
export async function removeEvent(eventId) {
  const id = Number(eventId);
  const club = await loadClub();
  if (!club.events.has(id)) return false;
  await removeEventFacts(id);
  await graph().putGraph(graphs.raw(id), []);
  await graph().putGraph(graphs.processed(id), []);
  return true;
}

/** The original file of an event, exactly as uploaded, or null. */
export async function originalFile(eventId) {
  const club = await loadClub();
  const facts = club.events.get(Number(eventId));
  if (!facts?.file) return null;
  const g = index(await graph().getGraph(graphs.files));
  const bucket = g.text(facts.file, arc('bucket')), key = g.text(facts.file, arc('key'));
  if (!bucket || !key) return null;
  const bytes = await store().read(bucket, key);
  return bytes && { bytes, key, mediaType: g.text(facts.file, arc('mediaType')) ?? 'application/json' };
}

export { championshipStatus };

// The read model: everything the pages need, read from the graph once per
// change. Fluree's transaction number moves on every commit, so the snapshot
// is rebuilt only when something was written; between writes a page costs one
// small request to Fluree and no queries.
//
//   snapshot()  →  { version, club, formats, concepts, events, docs, championships }
//
// `docs` carry each event's photos (../photos) as `images` and `featuredImage`.
//
// `events` are processed events as ../process reads them, with their club
// facts. `docs` and `championships` are the same things in the shape the
// site's pages and folds were written against (see ./document.js).
import { graph } from '../graph/index.js';
import { graphs } from '../graph/terms.js';
import { readClub, championshipStatus } from '../club/index.js';
import { readFormats, qualifyingPlaces } from '../points/index.js';
import { readConcepts } from '../concepts/index.js';
import { readProcessedEvent } from '../process/event.js';
import { readPhotos } from '../photos/index.js';
import { toDocument } from './document.js';

let cached = null;

/** Run `fn` over `items`, a few at a time, keeping order. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/** The championship as the pages know it. Pure. */
export function championshipView(c, { events, formats }) {
  const format = formats.find((f) => f.iri === c.pointsFormat) ?? null;
  const status = championshipStatus(c, events);
  return {
    slug: c.slug, name: c.name, season: c.season,
    // Worked out from the rounds uploaded, never set by hand.
    status: status.complete ? 'complete' : 'active',
    roundsUploaded: status.uploaded, roundsSpecified: status.specified, complete: status.complete,
    eventType: 'championship-fast-four',
    dropCount: c.droppedRounds,
    format: format?.id ?? null, formatLabel: format?.label ?? null,
    qualifyingPlaces: qualifyingPlaces(format),
    schedule: c.schedule.map((r) => ({ round: r.round, track: r.track, date: r.date, multiplier: r.doublePoints ? 2 : 1 })),
  };
}

async function build(g, version) {
  const [clubTriples, formatTriples, conceptTriples, photoTriples] = await Promise.all([g.getGraph(graphs.club), g.getGraph(graphs.pointsFormats), g.getGraph(graphs.concepts), g.getGraph(graphs.photos)]);
  const club = readClub(clubTriples);
  const photos = readPhotos(photoTriples);
  const formats = readFormats(formatTriples);
  const events = (await mapLimit([...club.events.values()], 6, async (facts) => {
    const [raw, processed] = await Promise.all([g.getGraph(graphs.raw(facts.id)), g.getGraph(graphs.processed(facts.id))]);
    const ev = readProcessedEvent(raw, processed);
    return ev && { ...ev, facts };
  })).filter(Boolean);
  const championships = club.championships.map((c) => championshipView(c, { events: club.events, formats }));
  const docs = events.map((ev) => toDocument(ev, { formats, photos: photos.get(ev.id) }));
  // Every event the club graph lists should have been readable.
  const whole = events.length === club.events.size;
  return { version, whole, club, formats, concepts: readConcepts(conceptTriples), events, docs, championships };
}

/** The current snapshot of the graph, rebuilt only when the ledger has moved. */
export async function snapshot() {
  const g = graph();
  const version = await g.version();
  if (cached && cached.graph === g && cached.version === version) return cached.value;
  const value = await build(g, version);
  // A snapshot missing an event is shown for this request only and built again for the next.
  cached = value.whole ? { graph: g, version, value } : null;
  return value;
}

/** Forget the snapshot (tests swap graphs under it). */
export const forgetSnapshot = () => { cached = null; };

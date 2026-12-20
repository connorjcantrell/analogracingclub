import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import rocketrml from 'rocketrml';

// Lift: turn one event file into RDF exactly as iRacing reported it, by
// running the mapping (event.rml.ttl, beside this module). No club rule is
// applied here: positions still count from 0, AI cars and no-shows are still
// present, and lap times and gaps are still whole ten-thousandths of a second.
// Classifying, ranking and paying points belong to processing.
//
// The mapping is a plain RML file so that any RML engine can run it unchanged.
// Like IMAGES_DIR (see ../images.js) it is found from the working directory:
// the repo root in dev and in tests, and /app in the image, where
// src/lib/server is copied in beside the build.
export const MAPPING_PATH = join(process.cwd(), 'src', 'lib', 'server', 'lift', 'event.rml.ttl');

/** The event inside an upload. iRacing's download wraps it as { type, data }; a bare event is accepted too. */
export function eventOf(parsed) {
  const wrapped = parsed && typeof parsed === 'object' && parsed.data && 'type' in parsed;
  const event = wrapped ? parsed.data : parsed;
  if (!event || typeof event.subsession_id !== 'number') {
    throw new Error('not an iRacing event file (missing subsession_id)');
  }
  return event;
}

/**
 * Flatten an event into the three row sets the mapping reads: one event row,
 * one row per session and one row per entry. A result row in the file names
 * neither its event nor its session, and an RML mapping cannot reach up to a
 * parent, so every row is given both keys here. Values pass through untouched.
 */
export function flatten(event) {
  const track = event.track ?? {};
  const rows = {
    event: [{
      subsession_id: event.subsession_id,
      start_time: event.start_time ?? null,
      track_id: track.track_id ?? null,
      track_name: track.track_name ?? null,
      config_name: track.config_name ?? null,
      category: track.category ?? null,
      corners_per_lap: event.corners_per_lap ?? null,
    }],
    sessions: [],
    entries: [],
  };
  for (const s of event.session_results ?? []) {
    rows.sessions.push({
      subsession_id: event.subsession_id,
      simsession_number: s.simsession_number,
      simsession_name: s.simsession_name ?? null,
      simsession_type: s.simsession_type ?? null,
    });
    for (const r of s.results ?? []) {
      rows.entries.push({
        subsession_id: event.subsession_id,
        simsession_number: s.simsession_number,
        cust_id: r.cust_id,
        // Only a person is a driver. An AI car keeps its id on the entry but
        // gets no driver link, so the mapping finds nothing to link to.
        driver_cust_id: r.ai === true ? null : r.cust_id,
        display_name: r.display_name ?? null,
        ai: r.ai === true,
        laps_complete: r.laps_complete ?? null,
        finish_position: r.finish_position ?? null,
        starting_position: r.starting_position ?? null,
        incidents: r.incidents ?? null,
        laps_lead: r.laps_lead ?? null,
        best_lap_time: r.best_lap_time ?? null,
        average_lap: r.average_lap ?? null,
        interval: r.interval ?? null,
        reason_out: r.reason_out ?? null,
        car_id: r.car_id ?? null,
        car_name: r.car_name ?? null,
      });
    }
  }
  return rows;
}

let mapping; // read once per process

/**
 * Lift one parsed event file. Returns the event's iRacing id and the event as
 * N-Triples lines, with no named graph: the caller decides where they go.
 */
export async function lift(parsed) {
  const event = eventOf(parsed);
  mapping ??= await readFile(MAPPING_PATH, 'utf8');
  const out = await rocketrml.parseFileLive(
    mapping,
    { 'rows.json': JSON.stringify(flatten(event)) },
    { toRDF: true, verbose: false, replace: false },
  );
  const triples = [...new Set(out.split('\n').map((l) => l.trim()).filter(Boolean))];
  return { eventId: event.subsession_id, triples };
}

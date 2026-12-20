// What the pages and the public JSON API read, from the read model (../read).
// The names follow the shape the pages were written against: a "series" here
// is a championship, and a "subsession" an event (see ../read/document.js).
import { graph } from '../graph/index.js';
import { graphs, arc, index } from '../graph/terms.js';
import { snapshot } from '../read/index.js';

const byStart = (a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? '');

/** Most recent race start time per championship slug. Pure. */
export function latestRaceOf(docs) {
  const latest = new Map();
  for (const d of docs) if (d.seriesSlug && (d.startTime ?? '') > (latest.get(d.seriesSlug) ?? '')) latest.set(d.seriesSlug, d.startTime);
  return latest;
}

// Championships still running first, then complete ones; within a group the
// one that raced most recently first.
export async function listSeries({ status = null } = {}) {
  const { championships, docs } = await snapshot();
  const latest = latestRaceOf(docs);
  const order = { active: 0, complete: 1 };
  return championships.filter((c) => !status || c.status === status)
    .sort((a, b) => order[a.status] - order[b.status] || (latest.get(b.slug) ?? '').localeCompare(latest.get(a.slug) ?? '') || a.slug.localeCompare(b.slug));
}

export async function getSeries(slug) {
  return (await snapshot()).championships.find((c) => c.slug === slug) ?? null;
}

export async function latestRaceBySeries() {
  return latestRaceOf((await snapshot()).docs);
}

/** The driver registry: every driver the club has seen, by name. */
export async function listDrivers() {
  const g = index(await graph().getGraph(graphs.drivers));
  return g.typed(arc('Driver')).map((d) => ({ custId: g.number(d, arc('iracingCustomerId')), displayName: g.text(d, arc('driverName')) }))
    .sort((a, b) => String(a.displayName).localeCompare(String(b.displayName)));
}

const summary = (d) => ({ ...d, simsessions: d.simsessions.map(({ results, ...s }) => s) });

/** Stored events, summary only (no result rows). */
export async function listSubsessions({ seriesSlug = null } = {}) {
  const { docs } = await snapshot();
  return docs.filter((d) => seriesSlug == null || d.seriesSlug === seriesSlug)
    .sort((a, b) => String(a.seriesSlug ?? '').localeCompare(String(b.seriesSlug ?? '')) || (a.round ?? 0) - (b.round ?? 0) || byStart(a, b))
    .map(summary);
}

/** A championship's rounds, in round order. */
export async function listSubsessionsFull({ seriesSlug }) {
  return (await snapshot()).docs.filter((d) => d.seriesSlug === seriesSlug).sort((a, b) => (a.round ?? 0) - (b.round ?? 0) || byStart(a, b));
}

/** Single sessions and special events, newest first. */
export async function listSpecialEvents() {
  return (await snapshot()).docs.filter((d) => d.seriesSlug == null).sort((a, b) => byStart(b, a));
}

export async function getSubsession(id) {
  return (await snapshot()).docs.find((d) => d._id === String(id)) ?? null;
}

/** Every concept in the concept graph, by slug order. */
export async function listConcepts() {
  return [...(await snapshot()).concepts.values()];
}

export async function getConcept(slug) {
  return (await snapshot()).concepts.get(slug) ?? null;
}

/**
 * The summaries the pages show for the terms they use: for each slug the
 * concept graph defines, its { label, definition, example }. A slug the graph
 * does not define is left out, and the page shows no summary for it.
 */
export async function glossary(slugs) {
  const { concepts } = await snapshot();
  const out = {};
  for (const slug of slugs) {
    const c = concepts.get(slug);
    if (c?.definition) out[slug] = { label: c.label, definition: c.definition, example: c.example ?? null };
  }
  return out;
}

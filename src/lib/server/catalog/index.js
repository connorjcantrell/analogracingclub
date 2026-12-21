import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Parser } from 'n3';
import { graph, rewrite } from '../graph/index.js';
import { graphs, arc, index, triple, str, RDFS_LABEL } from '../graph/terms.js';

// The car and track catalogs: what a poll can offer, so the admin picks
// options instead of typing them.
//
// Both are generated (scripts/catalog/collect.py) into catalog/cars.ttl and
// catalog/tracks.ttl, and those files are the source of truth. They are loaded
// into the graph when the app starts, each in a namespace and a named graph of
// its own, and the site reads them from there.
//
//   cars    a car series is what a car poll is voted on: one or more cars
//           that race together (Supercars Gen 3 is two cars). `analog` says
//           whether its cars have neither traction control nor ABS, with the
//           basis for saying so; the club races only analog cars.
//   tracks  every current track, with each of its layouts nested in it. A
//           track poll offers layouts, one option each.
//
// The admin can give a series a name of their own. It is kept apart from the
// generated file (graph/car-names), so generating the catalog again does not
// lose it, and it is the name the site shows.
export const SERIES_NS = 'https://analogracingclub.com/cars/series/';
export const TRACKS_NS = 'https://analogracingclub.com/tracks/';
const IDENTIFIER = 'http://purl.org/dc/terms/identifier';
const RDFS_COMMENT = 'http://www.w3.org/2000/01/rdf-schema#comment';
const PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
export const CATALOG_FILES = { cars: join('catalog', 'cars.ttl'), tracks: join('catalog', 'tracks.ttl') };

/**
 * Parse a catalog file into triples. Pure. In the file a car is nested in its
 * series and a layout in its track; here each gets an address of its own,
 * its parent's followed by its identifier, so a poll can point at it.
 */
export function parseCatalog(text) {
  const quads = new Parser().parse(text);
  const blank = (t) => t.termType === 'BlankNode';
  const idOf = new Map(quads.filter((q) => blank(q.subject) && q.predicate.value === IDENTIFIER).map((q) => [q.subject.value, q.object.value]));
  const parentOf = new Map(quads.filter((q) => blank(q.object)).map((q) => [q.object.value, q.subject.value]));
  const name = (t) => {
    if (!blank(t)) return t.value;
    if (!idOf.has(t.value) || !parentOf.has(t.value)) throw new Error('a nested entry of the catalog has no identifier');
    return `${parentOf.get(t.value)}/${idOf.get(t.value)}`;
  };
  return quads.map((q) => ({
    s: name(q.subject),
    p: q.predicate.value,
    o: q.object.termType === 'Literal'
      ? (q.object.language ? { value: q.object.value, lang: q.object.language } : { value: q.object.value, datatype: q.object.datatype.value })
      : { iri: name(q.object) },
  }));
}

/** Load both catalog files into the graph. Putting back an unchanged graph commits nothing. */
export async function loadCatalog(dir = process.cwd()) {
  const [cars, tracks] = await Promise.all([CATALOG_FILES.cars, CATALOG_FILES.tracks].map(async (f) => parseCatalog(await readFile(join(dir, f), 'utf8'))));
  await graph().putGraph(graphs.cars, cars);
  await graph().putGraph(graphs.tracks, tracks);
  forgetPictures();
  return { series: readSeries(cars).length, tracks: readTracks(tracks).length };
}

/**
 * The car series out of the catalog's triples, with the admin's names laid
 * over them. Pure. `name` is what the site shows: the admin's name when there
 * is one, otherwise the catalog's. `sourceName` is what the source calls it.
 */
export function readSeries(triples, names = []) {
  const g = index(triples), n = index(names);
  return g.typed(arc('CarSeries')).map((iri) => {
    const catalogName = g.text(iri, RDFS_LABEL), preferredName = n.text(iri, PREF_LABEL);
    return {
      iri, slug: iri.slice(SERIES_NS.length), name: preferredName ?? catalogName, catalogName, preferredName, sourceName: g.text(iri, arc('sourceName')),
      section: g.text(iri, arc('section')), analog: g.flag(iri, arc('analog')), basis: g.text(iri, arc('analogBasis')), club: g.flag(iri, arc('onClubList')) ?? false,
      manual: g.link(iri, arc('userManual')), note: g.text(iri, RDFS_COMMENT),
      cars: g.links(iri, arc('car')).map((c) => ({ iri: c, slug: g.text(c, IDENTIFIER), name: g.text(c, RDFS_LABEL), image: g.text(c, arc('image')), page: g.link(c, arc('sourcePage')) })),
    };
  }).sort((a, b) => Number(b.club) - Number(a.club) || a.name.localeCompare(b.name));
}

/** The tracks out of the catalog's triples, each with its layouts. Pure. A layout's `label` is how a poll option names it. */
export function readTracks(triples) {
  const g = index(triples);
  return g.typed(arc('Track')).map((iri) => {
    const name = g.text(iri, RDFS_LABEL);
    return {
      iri, slug: iri.slice(TRACKS_NS.length), name, image: g.text(iri, arc('image')), page: g.link(iri, arc('sourcePage')),
      layouts: g.links(iri, arc('hasLayout')).map((l) => {
        const layout = g.text(l, arc('layoutName'));
        return { iri: l, slug: g.text(l, IDENTIFIER), name: layout, label: layout ? `${name} - ${layout}` : name, shortName: g.text(l, arc('shortName')), type: g.text(l, arc('trackType')), lengthMiles: g.number(l, arc('lengthMiles')), turns: g.number(l, arc('turnCount')), night: g.flag(l, arc('nightRacing')) };
      }).sort((a, b) => a.label.localeCompare(b.label)),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** The catalog as the site reads it: from the graph, never from the files. */
export async function readCatalog() {
  const [cars, tracks, names] = await Promise.all([graphs.cars, graphs.tracks, graphs.carNames].map((g) => graph().getGraph(g)));
  return { series: readSeries(cars, names), tracks: readTracks(tracks) };
}

/** Give a car series the admin's own name, or with an empty name go back to the catalog's. */
/** How a name is looked up: case and spacing do not matter. */
export const nameKey = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * A picture for every name the catalogs know, so a poll's option can be shown
 * with one. Pure. An option is a name the admin picked from the catalog: a
 * series by the name the site shows (or the catalog's own, or its source's),
 * or a track layout by its label; a bare car or track name answers too. A
 * series is pictured by its first car that has one, a layout by its track.
 *   →  Map of nameKey(name) → path under static/
 */
export function pictureIndex(series, tracks) {
  const out = new Map();
  const add = (name, image) => { const k = nameKey(name); if (k && image && !out.has(k)) out.set(k, image); };
  for (const s of series) {
    const image = s.cars.find((c) => c.image)?.image ?? null;
    for (const name of [s.name, s.preferredName, s.catalogName, s.sourceName]) add(name, image);
  }
  // A car's own name, where no series goes by it.
  for (const s of series) for (const c of s.cars) add(c.name, c.image);
  for (const t of tracks) {
    for (const l of t.layouts) add(l.label, t.image);
    add(t.name, t.image);
  }
  return out;
}

/**
 * The track behind every name the track catalog knows: a layout by its label
 * ("Lime Rock Park - Classic") and a track by its own name, each to the
 * track's slug. Pure.   →  Map of nameKey(name) → track slug
 */
export function trackIndex(tracks) {
  const out = new Map();
  for (const t of tracks) {
    out.set(nameKey(t.name), t.slug);
    for (const l of t.layouts) if (!out.has(nameKey(l.label))) out.set(nameKey(l.label), t.slug);
  }
  return out;
}

/**
 * Which track an option of a track poll is, so that two layouts of one track
 * are known for the same track. An option picked from the catalog is found
 * there. One that was typed is read as "Track - Layout": the part before the
 * last " - " names the track (found in the catalog if it is there), and an
 * option with no " - " is a track by itself. Pure.
 */
export const trackOfLabel = (index) => (label) => {
  const whole = nameKey(label);
  if (index.has(whole)) return index.get(whole);
  const cut = String(label ?? '').lastIndexOf(' - ');
  const head = cut > 0 ? nameKey(String(label).slice(0, cut)) : whole;
  return index.get(head) ?? `name:${head}`;
};

// The pictures are asked for on every look at a poll, and the catalogs change
// only when the app loads them or the admin names a series, so they are kept
// for a while once read.
const PICTURES_KEPT_MS = 5 * 60 * 1000;
let pictures = null; // { graph, at, value: { pictures, tracks } }
/** Forget the pictures read (the catalogs or a series name changed; tests swap graphs under it). */
export const forgetPictures = () => { pictures = null; };

async function optionCatalog() {
  const g = graph();
  if (pictures && pictures.graph === g && Date.now() - pictures.at < PICTURES_KEPT_MS) return pictures.value;
  const { series, tracks } = await readCatalog();
  const value = { pictures: pictureIndex(series, tracks), tracks: trackIndex(tracks) };
  pictures = { graph: g, at: Date.now(), value };
  return value;
}

/** The picture index, read from the catalogs in the graph. Empty when they are not loaded. */
export const optionPictures = async () => (await optionCatalog()).pictures;

/** label → track, read from the track catalog in the graph (see trackOfLabel). Works with no catalog loaded. */
export const trackResolver = async () => trackOfLabel((await optionCatalog().catch(() => ({ tracks: new Map() }))).tracks);

export async function nameSeries(slug, name) {
  const { series } = await readCatalog();
  const found = series.find((s) => s.slug === slug);
  if (!found) throw new Error('series not found');
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (clean.length > 80) throw new Error('a series name can be at most 80 characters');
  if (clean && series.some((s) => s.slug !== slug && s.name.toLowerCase() === clean.toLowerCase())) throw new Error(`another series is already called ${clean}`);
  await rewrite(graphs.carNames, (before) => [
    ...before.filter((t) => !(t.s === found.iri && t.p === PREF_LABEL)),
    ...(clean && clean !== found.catalogName ? [triple(found.iri, PREF_LABEL, str(clean))] : []),
  ]);
  forgetPictures();
  return (await readCatalog()).series.find((s) => s.slug === slug);
}

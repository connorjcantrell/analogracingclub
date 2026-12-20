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
  return (await readCatalog()).series.find((s) => s.slug === slug);
}

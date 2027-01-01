// The concept graph: the club's own vocabulary, kept in the graph beside the
// facts it describes.
//
// Rune is where a concept is written down (SKOS: one preferred label, a
// definition, an example where it helps, and its broader, narrower and
// related concepts) and where it is changed. When the app starts it asks Rune
// for the whole graph (CONCEPTS_URL) and puts it in its own named graph; the
// pages read term summaries and tooltips back from there, so a definition is
// written once and shown everywhere. When Rune cannot be reached the named
// graph keeps what it held from the last start that did reach it.
import { Parser } from 'n3';
import { graph } from '../graph/index.js';
import { graphs, index, tail, BASE } from '../graph/terms.js';
import { CONCEPTS_URL } from '../config.js';

const SKOS = 'http://www.w3.org/2004/02/skos/core#';
const skos = (term) => `${SKOS}${term}`;

/** Turtle text as triples (see ../graph/terms.js). A blank node is given an IRI of its own, since the graph stores none. */
export function parseTurtle(text) {
  const name = (t) => (t.termType === 'BlankNode' ? `${BASE}genid/${t.value}` : t.value);
  return new Parser().parse(text).map((q) => ({
    s: name(q.subject),
    p: q.predicate.value,
    o: q.object.termType === 'Literal'
      ? (q.object.language ? { value: q.object.value, lang: q.object.language } : { value: q.object.value, datatype: q.object.datatype.value })
      : { iri: name(q.object) },
  }));
}

/** How long Rune is given to answer at start. */
const FETCH_MS = 5000;

/** The whole concept graph as Rune serves it: Turtle text. */
export async function fetchConcepts(url = CONCEPTS_URL, { fetch = globalThis.fetch } = {}) {
  const res = await fetch(url, { headers: { accept: 'text/turtle' }, signal: AbortSignal.timeout(FETCH_MS) }).catch((e) => { throw new Error(`Rune did not answer at ${url}: ${e.message}`); });
  if (!res.ok) throw new Error(`Rune answered ${res.status} at ${url}`);
  return res.text();
}

/**
 * Load the concept graph from Rune into the graph: `text` when the Turtle is
 * already in hand, otherwise fetched from `url`. Putting back an unchanged
 * graph commits nothing. An answer with no concepts in it is refused, so a
 * bad answer never empties what is stored.
 */
export async function loadConcepts({ text = null, url = CONCEPTS_URL, fetch = globalThis.fetch } = {}) {
  const triples = parseTurtle(text ?? await fetchConcepts(url, { fetch }));
  const count = readConcepts(triples).size;
  if (!count) throw new Error('the concept graph Rune gave holds no concepts');
  await graph().putGraph(graphs.concepts, triples);
  return count;
}

/**
 * The concepts out of the graph's triples. Pure. A Map from a concept's slug
 * (the last part of its IRI, such as "stake") to
 *   { slug, iri, label, altLabels, definition, example, broader, narrower, related, collection }
 * where broader, narrower and related are slugs and `collection` is the label
 * of the thematic group the concept sits in.
 */
export function readConcepts(triples) {
  const g = index(triples);
  const slugs = (s, p) => g.links(s, p).map(tail).sort();
  // A concept sits in one thematic collection. The "For review" collection is
  // not a theme: it lists concepts added or changed that the owner has not
  // yet reviewed, and each of those carries a note saying what to check.
  const collectionOf = new Map();
  const forReview = new Set();
  for (const c of g.typed(skos('Collection'))) {
    for (const m of g.links(c, skos('member'))) {
      if (tail(c) === 'collection-for-review') forReview.add(m); else collectionOf.set(m, g.text(c, skos('prefLabel')));
    }
  }
  const out = new Map();
  for (const iri of g.typed(skos('Concept'))) {
    const slug = tail(iri);
    out.set(slug, {
      slug, iri,
      label: g.text(iri, skos('prefLabel')),
      altLabels: g.all(iri, skos('altLabel')).map((o) => o.value).sort(),
      definition: g.text(iri, skos('definition')),
      example: g.text(iri, skos('example')),
      broader: slugs(iri, skos('broader')), narrower: slugs(iri, skos('narrower')), related: slugs(iri, skos('related')),
      collection: collectionOf.get(iri) ?? null,
      review: forReview.has(iri) ? g.text(iri, skos('editorialNote')) : null,
    });
  }
  return new Map([...out].sort(([a], [b]) => a.localeCompare(b)));
}

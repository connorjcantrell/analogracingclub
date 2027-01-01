// RDF terms, names and N-Triples for the club's graph.
//
// A triple is { s, p, o }: `s` and `p` are IRIs (strings) and `o` is either
// { iri } or { value, datatype } with `value` always a string, as RDF has it.
// Every name the app writes comes from here, so the vocabulary lives in one
// place: vocab/ontology.ttl describes these terms and the concept graph (in Rune) the
// concepts they stand for.

export const BASE = 'https://analogracingclub.com/';
export const NS = `${BASE}ns#`;        // the vocabulary (classes and properties)
export const CON = `${BASE}concept/`;  // the concept scheme
export const ID = `${BASE}id/`;        // the things themselves
const GRAPH = `${BASE}graph/`;

export const XSD = 'http://www.w3.org/2001/XMLSchema#';
export const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
export const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

/** A vocabulary term: arc('Event') is https://analogracingclub.com/ns#Event. */
export const arc = (term) => `${NS}${term}`;
/** A concept: con('heat') is https://analogracingclub.com/concept/heat. */
export const con = (slug) => `${CON}${slug}`;

/** The named graphs. One ledger holds them all (see the architecture spec). */
export const graphs = {
  club: `${GRAPH}club`,
  drivers: `${GRAPH}drivers`,
  files: `${GRAPH}files`,
  // Event photos: which pictures belong to each event, and the featured one (see ../photos).
  photos: `${GRAPH}photos`,
  // The followed YouTube channels and the race videos found on them (see ../videos).
  videos: `${GRAPH}videos`,
  // Discord: the server's scheduled events for the homepage's "Next race" banner (see ../discord).
  discordEvents: `${GRAPH}discord-events`,
  // Who each driver is on Discord: the user ids the admin has entered (see ../discord/roles.js).
  discordMembers: `${GRAPH}discord-members`,
  pointsFormats: `${GRAPH}points-formats`,
  concepts: `${GRAPH}concepts`,
  raw: (eventId) => `${GRAPH}event/${eventId}/raw`,
  processed: (eventId) => `${GRAPH}event/${eventId}/processed`,
  // Every poll's definition and options, then one graph per poll for what
  // its drivers hold and place (see ../poll).
  polls: `${GRAPH}polls`,
  poll: (slug) => `${GRAPH}poll/${slug}`,
  // The car and track catalogs, loaded from catalog/*.ttl at start, and the
  // names the admin has given to car series (see ../catalog).
  cars: `${GRAPH}cars`,
  tracks: `${GRAPH}tracks`,
  carNames: `${GRAPH}car-names`,
};

/** IRIs of things. Keys come from iRacing or from a slug the admin chose. */
export const ids = {
  event: (id) => `${ID}event/${id}`,
  driver: (custId) => `${ID}driver/${custId}`,
  season: (slug) => `${ID}season/${slug}`,
  championship: (slug) => `${ID}championship/${slug}`,
  plannedRound: (slug, round) => `${ID}championship/${slug}/round/${round}`,
  pointsFormat: (name, version) => `${ID}points-format/${name}/v${version}`,
  file: (sha256) => `${ID}file/${sha256}`,
  photo: (eventId, key) => `${ID}event/${eventId}/photo/${key}`,
  channel: (id) => `${ID}channel/${id}`,
  video: (id) => `${ID}video/${id}`,
  discordEvent: (id) => `${ID}discord-event/${id}`,
  poll: (slug) => `${ID}poll/${slug}`,
  pollOption: (slug, key) => `${ID}poll/${slug}/option/${key}`,
  holding: (slug, custId) => `${ID}poll/${slug}/holding/${custId}`,
  ballot: (slug, custId) => `${ID}poll/${slug}/ballot/${custId}`,
  allocation: (slug, custId, key) => `${ID}poll/${slug}/ballot/${custId}/allocation/${key}`,
};

/** The last path segment of an IRI under /id/: the slug or number it was minted from. */
export const tail = (iri) => String(iri ?? '').split('/').pop();

// --- objects -------------------------------------------------------------

export const ref = (iri) => ({ iri });
export const str = (v) => ({ value: String(v), datatype: `${XSD}string` });
export const int = (v) => ({ value: String(Math.trunc(Number(v))), datatype: `${XSD}integer` });
export const bool = (v) => ({ value: v ? 'true' : 'false', datatype: `${XSD}boolean` });
export const dateTime = (v) => ({ value: new Date(v).toISOString(), datatype: `${XSD}dateTime` });
export const triple = (s, p, o) => ({ s, p, o });

// --- reading a graph -----------------------------------------------------

/**
 * Index triples for lookups. Returns helpers over one graph's triples:
 *   all(s, p)   every object of s p, as terms
 *   one(s, p)   the first of them, or null
 *   text / number / flag / link (s, p)   that object as a JS value, or null
 *   subjects(p, oIri)   every subject with p pointing at oIri
 *   typed(classIri)     every subject of that class
 */
export function index(triples) {
  const bySubject = new Map();
  for (const t of triples) {
    let preds = bySubject.get(t.s);
    if (!preds) bySubject.set(t.s, (preds = new Map()));
    const objs = preds.get(t.p);
    if (objs) objs.push(t.o); else preds.set(t.p, [t.o]);
  }
  const all = (s, p) => bySubject.get(s)?.get(p) ?? [];
  const one = (s, p) => all(s, p)[0] ?? null;
  const text = (s, p) => { const o = one(s, p); return o == null ? null : o.iri ?? o.value; };
  const number = (s, p) => { const o = one(s, p); const n = o == null ? NaN : Number(o.value); return Number.isFinite(n) ? n : null; };
  const flag = (s, p) => { const o = one(s, p); return o == null ? null : o.value === 'true' || o.value === '1'; };
  const link = (s, p) => one(s, p)?.iri ?? null;
  const links = (s, p) => all(s, p).map((o) => o.iri).filter(Boolean);
  const subjects = (p, oIri) => {
    const out = [];
    for (const [s, preds] of bySubject) if ((preds.get(p) ?? []).some((o) => o.iri === oIri)) out.push(s);
    return out;
  };
  const typed = (classIri) => subjects(RDF_TYPE, classIri);
  return { all, one, text, number, flag, link, links, subjects, typed, has: (s) => bySubject.has(s), size: triples.length };
}

// --- N-Triples -----------------------------------------------------------

const ESCAPES = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const escapeLiteral = (v) => String(v).replace(/[\\"\n\r\t]/g, (c) => ESCAPES[c]);
// An IRI may not hold these characters; a name that would put one there is a bug upstream.
const BAD_IRI = /[\u0000-\u0020<>"{}|^`\\]/;
export const checkIri = (iri) => {
  if (typeof iri !== 'string' || !iri || BAD_IRI.test(iri)) throw new Error(`not a usable IRI: ${JSON.stringify(iri)}`);
  return iri;
};

const objectText = (o) => (o.iri != null
  ? `<${checkIri(o.iri)}>`
  : `"${escapeLiteral(o.value)}"${o.lang ? `@${o.lang}` : o.datatype && o.datatype !== `${XSD}string` ? `^^<${checkIri(o.datatype)}>` : ''}`);

/** Triples as N-Triples text, one statement per line, duplicates removed. */
export function toNTriples(triples) {
  const lines = new Set();
  for (const t of triples) lines.add(`<${checkIri(t.s)}> <${checkIri(t.p)}> ${objectText(t.o)} .`);
  return lines.size ? `${[...lines].join('\n')}\n` : '';
}

const UNESCAPE = { t: '\t', b: '\b', n: '\n', r: '\r', f: '\f', '"': '"', "'": "'", '\\': '\\' };
const unescapeLiteral = (v) => v.replace(/\\(?:u([0-9A-Fa-f]{4})|U([0-9A-Fa-f]{8})|(.))/g,
  (_, u4, u8, c) => (u4 || u8 ? String.fromCodePoint(parseInt(u4 || u8, 16)) : UNESCAPE[c] ?? c));

const LINE = /^<([^>]*)>\s+<([^>]*)>\s+(?:<([^>]*)>|"((?:[^"\\]|\\.)*)"(?:\^\^<([^>]*)>|@([A-Za-z0-9-]+))?)\s*\.\s*$/;

/** Parse N-Triples text (IRI subjects only, which is all the app writes). */
export function fromNTriples(text) {
  const out = [];
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = LINE.exec(line);
    if (!m) throw new Error(`cannot read N-Triples line: ${line.slice(0, 120)}`);
    const [, s, p, oIri, lit, datatype, lang] = m;
    out.push({ s, p, o: oIri != null ? { iri: oIri } : { value: unescapeLiteral(lit), datatype: lang ? undefined : datatype ?? `${XSD}string`, ...(lang ? { lang } : {}) } });
  }
  return out;
}

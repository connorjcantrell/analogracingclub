// The graph: one Fluree ledger, read and written one named graph at a time.
//
// The app needs three things from Fluree, and this module is the only place
// that knows how to ask for them over HTTP:
//   getGraph(iri)            every triple of one named graph (a SPARQL SELECT)
//   putGraph(iri, triples)   make the graph hold exactly these triples. Fluree
//                            commits only the difference, so putting back an
//                            unchanged graph commits nothing.
//   version()                the ledger's transaction number, which moves on
//                            every commit; read models are cached against it.
//
// memoryGraph() is the same interface held in memory. The tests use it, so
// the whole pipeline runs with no server; test/stack.test.js then runs the
// same pipeline against a real Fluree.
//
// Every graph the app writes says which graph it is: one triple naming the
// graph itself as a named graph. A read checks for it. Fluree 5.0.2 was seen
// to answer a read of one named graph with the contents of another for a
// moment after its background indexer publishes (20 December 2026: two
// graphs created in neighbouring commits, swapped for under a tenth of a
// second). A read that comes back as another graph, or empty when this
// process knows the graph has content, is asked again, and fails loudly if it
// stays wrong, so a wrong answer is never shown, cached or written back.
import { FLUREE_URL, FLUREE_LEDGER } from '../config.js';
import { toNTriples, fromNTriples, checkIri, XSD, RDF_TYPE } from './terms.js';

const NAMED_GRAPH = 'http://www.w3.org/ns/sparql-service-description#NamedGraph';
const isMark = (t) => t.p === RDF_TYPE && t.o.iri === NAMED_GRAPH;
const markLine = (iri) => `<${checkIri(iri)}> <${RDF_TYPE}> <${NAMED_GRAPH}> .\n`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SELECT_GRAPH = (iri) => `SELECT ?s ?p ?o WHERE { GRAPH <${checkIri(iri)}> { ?s ?p ?o } }`;

// A SPARQL JSON binding as one of our terms. Fluree reports a plain string
// without a datatype; everything else carries one.
const termOf = (b) => (b.type === 'uri' ? { iri: b.value }
  : { value: b.value, datatype: b.datatype ?? `${XSD}string`, ...(b['xml:lang'] ? { lang: b['xml:lang'] } : {}) });

export function flureeGraph({ url = FLUREE_URL, ledger = FLUREE_LEDGER, fetch = globalThis.fetch, retries = 25, retryMs = 120 } = {}) {
  const api = `${url.replace(/\/+$/, '')}/v1/fluree`;
  const at = encodeURIComponent(ledger).replace(/%3A/gi, ':');
  let ready = null;
  // Graphs this process has seen holding content, and how often a read had to be asked again.
  const known = new Set();
  const stats = { reread: 0 };

  const call = async (path, init) => {
    let res;
    try { res = await fetch(`${api}${path}`, init); }
    catch (e) { throw new Error(`Fluree is not reachable at ${url} (${e.cause?.code ?? e.message})`); }
    return res;
  };
  const fail = async (what, res) => new Error(`Fluree ${what} failed: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);

  // Create the ledger the first time it is needed. A 409 means it is there.
  const ensure = () => (ready ??= (async () => {
    const res = await call('/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ledger }) });
    if (!res.ok && res.status !== 409) throw await fail(`create ${ledger}`, res);
  })().catch((e) => { ready = null; throw e; }));

  const select = async (iri) => {
    const res = await call(`/query/${at}`, {
      method: 'POST',
      headers: { 'content-type': 'application/sparql-query', accept: 'application/sparql-results+json' },
      body: SELECT_GRAPH(iri),
    });
    // A graph nobody has written yet does not exist; it reads as empty.
    if (res.status === 404) return [];
    if (!res.ok) throw await fail(`query ${iri}`, res);
    const { results } = await res.json();
    return results.bindings.map((b) => ({ s: b.s.value, p: b.p.value, o: termOf(b.o) }));
  };

  return {
    kind: 'fluree',
    ledger,
    stats,
    async getGraph(iri) {
      await ensure();
      for (let attempt = 0; ; attempt += 1) {
        const all = await select(iri);
        const marks = all.filter(isMark);
        const foreign = marks.some((t) => t.s !== iri);
        const missing = all.length === 0 && known.has(iri);
        if (!foreign && !missing) {
          const triples = all.filter((t) => !(isMark(t) && t.s === iri));
          if (triples.length) known.add(iri);
          return triples;
        }
        if (attempt >= retries) {
          throw new Error(foreign
            ? `Fluree answered a read of ${iri} with the contents of another graph (${marks.find((t) => t.s !== iri).s}), ${retries + 1} times running`
            : `Fluree answered a read of ${iri} as empty, ${retries + 1} times running, though it holds content`);
        }
        stats.reread += 1;
        await sleep(retryMs);
      }
    },
    async putGraph(iri, triples) {
      await ensure();
      const text = typeof triples === 'string' ? triples : toNTriples(triples);
      const empty = !text.trim();
      const res = await call(`/data/${at}?graph=${encodeURIComponent(checkIri(iri))}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/n-triples' },
        body: empty ? '' : `${text.endsWith('\n') ? text : `${text}\n`}${markLine(iri)}`,
      });
      if (!res.ok) throw await fail(`write ${iri}`, res);
      if (empty) known.delete(iri); else known.add(iri);
    },
    async version() {
      await ensure();
      const res = await call(`/info/${at}`, { headers: { accept: 'application/json' } });
      if (!res.ok) throw await fail('info', res);
      const info = await res.json();
      return info.ledger?.t ?? info.t ?? 0;
    },
    async health() {
      try { return (await fetch(`${url.replace(/\/+$/, '')}/health`)).ok; }
      catch { return false; }
    },
  };
}

/** The same interface in memory, for tests and for nothing else. */
export function memoryGraph() {
  const store = new Map();
  let t = 0;
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  return {
    kind: 'memory',
    async getGraph(iri) { return fromNTriples((store.get(checkIri(iri)) ?? []).join('\n')); },
    async putGraph(iri, triples) {
      const text = typeof triples === 'string' ? toNTriples(fromNTriples(triples)) : toNTriples(triples);
      const lines = text.split('\n').filter(Boolean).sort();
      if (same(lines, store.get(iri) ?? [])) return;
      if (lines.length) store.set(iri, lines); else store.delete(iri);
      t += 1;
    },
    async version() { return t; },
    async health() { return true; },
    graphNames: () => [...store.keys()],
  };
}

// The app's one graph. Tests swap it with useGraph().
let current = null;
export const graph = () => (current ??= flureeGraph());
export const useGraph = (g) => { current = g; };

// Writers that read a graph, change it and put it back must not interleave.
// The app is the only writer, so one queue per process is enough.
let queue = Promise.resolve();
export function exclusive(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

/** Read a graph, let `change` turn its triples into new ones, and put them back. */
export const rewrite = (iri, change) => exclusive(async () => {
  const before = await graph().getGraph(iri);
  const after = await change(before);
  await graph().putGraph(iri, after);
  return after;
});

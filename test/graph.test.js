import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flureeGraph, memoryGraph } from '../src/lib/server/graph/index.js';
import { toNTriples, fromNTriples, triple, ref, str, int, bool, RDF_TYPE } from '../src/lib/server/graph/terms.js';

const G1 = 'https://analogracingclub.com/graph/one', G2 = 'https://analogracingclub.com/graph/two';
const NAMED = 'http://www.w3.org/ns/sparql-service-description#NamedGraph';
const one = [triple('https://x/a', 'https://x/p', str('first'))];
const two = [triple('https://x/b', 'https://x/p', str('second'))];

// A stand-in for Fluree's HTTP API: stores what is PUT, and answers each read
// of a graph with the next scripted answer for it (or the truth when the
// script has run out).
function fakeFluree(script = {}) {
  const stored = new Map();
  const calls = { put: [], query: 0 };
  const bindings = (text) => fromNTriples(text).map((t) => ({
    s: { type: 'uri', value: t.s }, p: { type: 'uri', value: t.p },
    o: t.o.iri ? { type: 'uri', value: t.o.iri } : { type: 'literal', value: t.o.value, datatype: t.o.datatype },
  }));
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (u.pathname.endsWith('/create')) return json({ ok: true });
    if (u.pathname.includes('/data/')) { const g = u.searchParams.get('graph'); stored.set(g, init.body); calls.put.push([g, init.body]); return json({ t: calls.put.length }); }
    if (u.pathname.includes('/query/')) {
      calls.query += 1;
      const g = /GRAPH <([^>]+)>/.exec(init.body)[1];
      const scripted = script[g]?.shift();
      return json({ results: { bindings: bindings(scripted !== undefined ? scripted(stored) : stored.get(g) ?? '') } });
    }
    return json({ ledger: { t: calls.put.length } });
  };
  return { fetch, stored, calls };
}

test('N-Triples round trip: literals, datatypes, language tags and escapes', () => {
  const triples = [
    triple('https://x/s', 'https://x/name', str('Line one\n"quoted" \\ back')),
    triple('https://x/s', 'https://x/n', int(42)),
    triple('https://x/s', 'https://x/ok', bool(true)),
    triple('https://x/s', 'https://x/link', ref('https://x/o')),
    { s: 'https://x/s', p: 'https://x/label', o: { value: 'Stake', lang: 'en' } },
  ];
  const back = fromNTriples(toNTriples(triples));
  assert.deepEqual(back.map((t) => [t.s, t.p, t.o.iri ?? t.o.value, t.o.lang ?? t.o.datatype ?? null]),
    triples.map((t) => [t.s, t.p, t.o.iri ?? t.o.value, t.o.lang ?? t.o.datatype ?? null]));
  assert.throws(() => toNTriples([triple('not an iri', 'https://x/p', str('x'))]), /not a usable IRI/);
});

test('every graph written says which graph it is, and a read hides that again', async () => {
  const f = fakeFluree();
  const g = flureeGraph({ url: 'http://fluree.test', ledger: 't:main', fetch: f.fetch, retryMs: 1 });
  await g.putGraph(G1, one);
  assert.match(f.stored.get(G1), new RegExp(`<${G1}> <${RDF_TYPE}> <${NAMED}> \\.`));
  assert.deepEqual(await g.getGraph(G1), fromNTriples(toNTriples(one)));
  // An empty graph is written as nothing at all, and reads as empty.
  await g.putGraph(G1, []);
  assert.equal(f.stored.get(G1), '');
  assert.deepEqual(await g.getGraph(G1), []);
  assert.deepEqual(await g.getGraph('https://analogracingclub.com/graph/never-written'), []);
});

test('a read answered with another graph\'s contents is asked again', async () => {
  const f = fakeFluree({ [G1]: [(stored) => stored.get(G2), (stored) => stored.get(G2)] });
  const g = flureeGraph({ url: 'http://fluree.test', ledger: 't:main', fetch: f.fetch, retryMs: 1 });
  await g.putGraph(G1, one);
  await g.putGraph(G2, two);
  // Fluree answers twice with graph two, then with the truth.
  assert.deepEqual((await g.getGraph(G1)).map((t) => t.o.value), ['first']);
  assert.equal(g.stats.reread, 2);
  assert.deepEqual((await g.getGraph(G2)).map((t) => t.o.value), ['second']);
});

test('a read answered as empty, for a graph known to hold content, is asked again', async () => {
  const f = fakeFluree({ [G1]: [() => ''] });
  const g = flureeGraph({ url: 'http://fluree.test', ledger: 't:main', fetch: f.fetch, retryMs: 1 });
  await g.putGraph(G1, one);
  assert.equal((await g.getGraph(G1)).length, 1);
  assert.equal(g.stats.reread, 1);
});

test('a read that stays wrong fails, and nothing wrong is returned', async () => {
  const wrong = Array.from({ length: 10 }, () => (stored) => stored.get(G2));
  const f = fakeFluree({ [G1]: wrong });
  const g = flureeGraph({ url: 'http://fluree.test', ledger: 't:main', fetch: f.fetch, retries: 3, retryMs: 1 });
  await g.putGraph(G1, one);
  await g.putGraph(G2, two);
  await assert.rejects(g.getGraph(G1), /answered a read of .*graph\/one with the contents of another graph \(.*graph\/two\)/);
});

test('the in-memory graph behaves the same: put replaces, an unchanged put commits nothing', async () => {
  const g = memoryGraph();
  await g.putGraph(G1, one);
  const t = await g.version();
  await g.putGraph(G1, one);
  assert.equal(await g.version(), t);
  await g.putGraph(G1, two);
  assert.equal(await g.version(), t + 1);
  assert.deepEqual((await g.getGraph(G1)).map((x) => x.o.value), ['second']);
  await g.putGraph(G1, []);
  assert.deepEqual(await g.getGraph(G1), []);
});

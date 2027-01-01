import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { useGraph, memoryGraph, graph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { graphs } from '../src/lib/server/graph/terms.js';
import { forgetSnapshot } from '../src/lib/server/read/index.js';
import { parseTurtle, readConcepts, loadConcepts, fetchConcepts } from '../src/lib/server/concepts/index.js';
import { glossary, listConcepts, getConcept } from '../src/lib/server/api/queries.js';
import { UI_CONCEPTS, definitionOf } from '../src/lib/concepts.js';

// The concept graph is kept in Rune, and the app asks Rune for it at start.
// The tests cannot: this is the whole graph as Rune served it on 26 December
// 2026 (/g/analog-racing-club/export.ttl), kept to stand in for its answer.
const TEXT = readFileSync(new URL('./fixtures/concepts-from-rune.ttl', import.meta.url), 'utf8');
const COUNT = 132;
const fromRune = () => readConcepts(parseTurtle(TEXT));
const answering = (text, status = 200) => async () => ({ ok: status === 200, status, text: async () => text });
async function fresh() { useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot(); }

test('what Rune serves reads as concepts, each with one label and a definition', () => {
  const concepts = fromRune();
  assert.equal(concepts.size, COUNT);
  for (const c of concepts.values()) {
    assert.ok(c.label, `${c.slug} has a label`);
    assert.ok(c.definition, `${c.slug} has a definition`);
    for (const other of [...c.broader, ...c.narrower, ...c.related]) assert.ok(concepts.has(other), `${c.slug} points at ${other}, which exists`);
  }
  const stake = concepts.get('stake');
  assert.equal(stake.label, 'Stake');
  assert.equal(stake.collection, 'Stake');
  assert.match(stake.definition, /^A driver's share of all points paid in a season/);
  assert.ok(stake.related.includes('stake-points'));
  assert.deepEqual(concepts.get('heat').broader, ['race-session']);
  assert.deepEqual(concepts.get('schedule-poll').broader, ['track-poll']);
  // The rules as the owner has them in Rune, which the code follows.
  assert.match(concepts.get('provisional').definition, /fewer than two of the season's events/);
  assert.match(concepts.get('qualifying-points').definition, /only when the race after qualifying starts from an inverted grid/);
  assert.match(concepts.get('car-poll').definition, /options are car series/);
  assert.ok(!concepts.has('ai-car') && !concepts.has('cleanest-driver'));
});

test('the concept graph is asked of Rune, stored in the graph and reads back the same', async () => {
  await fresh();
  const asked = [];
  const fetch = async (url, init) => { asked.push([url, init.headers.accept]); return answering(TEXT)(); };
  assert.equal(await loadConcepts({ url: 'http://rune.test/g/club/export.ttl', fetch }), COUNT);
  assert.deepEqual(asked, [['http://rune.test/g/club/export.ttl', 'text/turtle']]);
  const stored = readConcepts(await graph().getGraph(graphs.concepts));
  assert.deepEqual([...stored], [...fromRune()]);
  // Loading an unchanged graph commits nothing.
  const before = await graph().version();
  await loadConcepts({ text: TEXT });
  assert.equal(await graph().version(), before);
});

test('when Rune cannot be reached, or gives no concepts, the graph keeps what it held', async () => {
  await fresh();
  await loadConcepts({ text: TEXT });
  const before = await graph().version();
  await assert.rejects(loadConcepts({ url: 'http://rune.test/x', fetch: async () => { throw new Error('connection refused'); } }), /Rune did not answer at http:\/\/rune\.test\/x: connection refused/);
  await assert.rejects(loadConcepts({ url: 'http://rune.test/x', fetch: answering('', 404) }), /Rune answered 404/);
  await assert.rejects(loadConcepts({ fetch: answering('@prefix skos: <http://www.w3.org/2004/02/skos/core#> .') }), /holds no concepts/);
  await assert.rejects(fetchConcepts('http://rune.test/x', { fetch: answering('', 500) }), /Rune answered 500/);
  assert.equal(await graph().version(), before);
  assert.equal((await listConcepts()).length, COUNT);
});

test('the pages get their summaries from the stored graph', async () => {
  await fresh();
  // Nothing stored yet: no summaries, and a page falls back to its own text.
  assert.deepEqual(await glossary(UI_CONCEPTS), {});
  assert.equal(definitionOf({}, 'stake', 'fallback'), 'fallback');
  await loadConcepts({ text: TEXT });
  const terms = await glossary(['stake', 'provisional', 'no-such-concept']);
  assert.deepEqual(Object.keys(terms), ['stake', 'provisional']);
  assert.deepEqual(terms.stake, {
    label: 'Stake',
    definition: "A driver's share of all points paid in a season, scaled by how cleanly they drove; it is converted into stake points for the polls that shape the next season and resets when that season starts.",
    example: "A driver holding 12.5% of the season's stake.",
  });
  assert.equal(terms.provisional.example, null);
  assert.equal(definitionOf(terms, 'stake'), terms.stake.definition);
  assert.equal((await listConcepts()).length, COUNT);
  assert.equal((await getConcept('incidents-per-corner')).label, 'Incidents per corner');
  assert.equal(await getConcept('nope'), null);
});

test('every concept the pages show is defined in the concept graph', () => {
  const concepts = fromRune();
  assert.deepEqual(UI_CONCEPTS.filter((slug) => !concepts.has(slug)), []);
  assert.equal(new Set(UI_CONCEPTS).size, UI_CONCEPTS.length, 'no slug listed twice');
});

test('a change to a definition reaches the pages on the next load', async () => {
  await fresh();
  await loadConcepts({ text: TEXT });
  const edited = TEXT.replace('A driver holding 12.5% of the season\'s stake.', 'A driver holding a quarter of the season\'s stake.');
  await loadConcepts({ text: edited });
  assert.equal((await glossary(['stake'])).stake.example, "A driver holding a quarter of the season's stake.");
});

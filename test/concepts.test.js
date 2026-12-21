import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { useGraph, memoryGraph, graph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { graphs } from '../src/lib/server/graph/terms.js';
import { forgetSnapshot } from '../src/lib/server/read/index.js';
import { parseTurtle, readConcepts, loadConcepts } from '../src/lib/server/concepts/index.js';
import { glossary, listConcepts, getConcept } from '../src/lib/server/api/queries.js';
import { UI_CONCEPTS, definitionOf } from '../src/lib/concepts.js';

const FILE = new URL('../vocab/concepts.ttl', import.meta.url);
const fromFile = () => readConcepts(parseTurtle(readFileSync(FILE, 'utf8')));
async function fresh() { useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot(); }

test('the concept file reads as concepts, each with one label and a definition', () => {
  const concepts = fromFile();
  assert.equal(concepts.size, 131);
  for (const c of concepts.values()) {
    assert.ok(c.label, `${c.slug} has a label`);
    assert.ok(c.definition, `${c.slug} has a definition`);
    assert.ok(c.collection, `${c.slug} sits in a group`);
    for (const other of [...c.broader, ...c.narrower, ...c.related]) assert.ok(concepts.has(other), `${c.slug} points at ${other}, which exists`);
  }
  const stake = concepts.get('stake');
  assert.equal(stake.label, 'Stake');
  assert.match(stake.definition, /^A driver's share of all points paid in a season/);
  assert.ok(stake.related.includes('stake-points'));
  assert.deepEqual(concepts.get('heat').broader, ['race-session']);
});

test('a concept added or changed since the owner last looked is marked for review', () => {
  const concepts = fromFile();
  const pending = [...concepts.values()].filter((c) => c.review);
  assert.deepEqual(pending.map((c) => c.slug).sort(), [
    'clean-driving-highlight', 'cleanliness-rank', 'club-rate', 'driver-account', 'fast-four', 'incidents-per-corner', 'inverted-grid',
    'invitation', 'no-repeat-rule', 'performance-rank', 'poll', 'poll-status', 'poll-winner', 'profile', 'provisional', 'qualifying-points',
    'round-count', 'schedule-poll', 'stage', 'stake-points', 'tally', 'tie-break', 'track-category',
  ]);
  for (const c of pending) {
    assert.match(c.review, /^For review\. (Added|Changed) 2[01] December 2026/);
    assert.notEqual(c.collection, 'For review', `${c.slug} keeps its own group`);
  }
  assert.equal(concepts.get('stake').review, null);
  // The rules main had moved on from say so: the old wording is named in the note.
  assert.match(concepts.get('provisional').review, /when main was merged into kg/);
  assert.match(concepts.get('provisional').definition, /fewer than two of the club's last eight races/);
  assert.match(concepts.get('qualifying-points').definition, /only when the race after qualifying starts from an inverted grid/);
  assert.deepEqual(concepts.get('schedule-poll').broader, ['track-poll']);
});

test('the concept graph is stored in the graph and reads back the same', async () => {
  await fresh();
  assert.equal(await loadConcepts(), 131);
  const stored = readConcepts(await graph().getGraph(graphs.concepts));
  assert.deepEqual([...stored], [...fromFile()]);
  // Loading an unchanged file commits nothing.
  const before = await graph().version();
  await loadConcepts();
  assert.equal(await graph().version(), before);
});

test('the pages get their summaries from the stored graph', async () => {
  await fresh();
  // Nothing stored yet: no summaries, and a page falls back to its own text.
  assert.deepEqual(await glossary(UI_CONCEPTS), {});
  assert.equal(definitionOf({}, 'stake', 'fallback'), 'fallback');
  await loadConcepts();
  const terms = await glossary(['stake', 'provisional', 'no-such-concept']);
  assert.deepEqual(Object.keys(terms), ['stake', 'provisional']);
  assert.deepEqual(terms.stake, {
    label: 'Stake',
    definition: "A driver's share of all points paid in a season, scaled by how cleanly they drove; it is converted into stake points for the polls that shape the next season and resets when that season starts.",
    example: "A driver holding 12.5% of the season's stake.",
  });
  assert.equal(terms.provisional.example, null);
  assert.equal(definitionOf(terms, 'stake'), terms.stake.definition);
  assert.equal((await listConcepts()).length, 131);
  assert.equal((await getConcept('incidents-per-corner')).label, 'Incidents per corner');
  assert.equal(await getConcept('nope'), null);
});

test('every concept the pages show is defined in the concept graph', () => {
  const concepts = fromFile();
  assert.deepEqual(UI_CONCEPTS.filter((slug) => !concepts.has(slug)), []);
  assert.equal(new Set(UI_CONCEPTS).size, UI_CONCEPTS.length, 'no slug listed twice');
});

test('a change to a definition reaches the pages on the next load', async () => {
  await fresh();
  await loadConcepts();
  const edited = readFileSync(FILE, 'utf8').replace('A driver holding 12.5% of the season\'s stake.', 'A driver holding a quarter of the season\'s stake.');
  await graph().putGraph(graphs.concepts, parseTurtle(edited));
  assert.equal((await glossary(['stake'])).stake.example, "A driver holding a quarter of the season's stake.");
});

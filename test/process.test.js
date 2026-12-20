import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { lift } from '../src/lib/server/lift/index.js';
import { fromNTriples, toNTriples, arc, con, index } from '../src/lib/server/graph/terms.js';
import { sessionKind, readRawEvent, classify, processEvent, readProcessedEvent, positionPoints } from '../src/lib/server/process/event.js';
import { formatTriples, readFormats, qualifyingPlaces } from '../src/lib/server/points/index.js';
import { POINTS_FORMATS } from '../src/lib/server/points/formats.js';

const formats = readFormats(POINTS_FORMATS.flatMap(formatTriples));
const format = (id) => formats.find((f) => f.id === id);
const rawOf = async (id) => {
  const { triples } = await lift(JSON.parse(readFileSync(new URL(`../data/eventresult-${id}.json`, import.meta.url), 'utf8')));
  const parsed = fromNTriples(triples.join('\n'));
  return { triples: parsed, raw: readRawEvent(parsed) };
};
const paid = (sessions) => sessions.reduce((a, s) => a + s.rows.reduce((x, r) => x + r.points, 0), 0);
const kinds = (sessions) => sessions.map((s) => s.kind);

test('a session\'s kind is read from its type and name', () => {
  assert.equal(sessionKind({ type: 3, name: 'PRACTICE' }), 'practice');
  assert.equal(sessionKind({ type: 3, name: 'WARMUP' }), 'warmup');
  assert.equal(sessionKind({ type: 5, name: 'QUALIFY' }), 'qualifying');
  assert.equal(sessionKind({ type: 6, name: 'HEAT 1' }), 'heat');
  assert.equal(sessionKind({ type: 6, name: 'FEATURE' }), 'feature');
  // An event with no heat: its one race is the feature.
  assert.equal(sessionKind({ type: 6, name: 'RACE' }), 'feature');
});

test('the points formats survive the trip through the graph', () => {
  assert.deepEqual(formats.map((f) => f.id), ['fast-four/v1', 'fast-four/v2', 'incremental/v1']);
  const v1 = format('fast-four/v1'), v2 = format('fast-four/v2'), inc = format('incremental/v1');
  assert.deepEqual(Object.values(v1.tables.qualifying), [7, 5, 3, 1]);
  assert.deepEqual(Object.values(v1.tables.feature), [20, 18, 16, 14, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.equal(v2.tables.feature[1], 22);
  assert.equal(v2.tables.feature[16], 2);
  assert.equal(v2.tables.feature[17], 1);
  assert.equal(v2.tables.feature[32], 1);
  assert.equal(v2.tables.feature[33], undefined);
  assert.equal(v1.lapLedBonus, 1);
  assert.equal(inc.lapLedBonus, 0);
  assert.deepEqual(inc.fieldSize, ['feature']);
  assert.equal(qualifyingPlaces(v1), 4);
  assert.equal(qualifyingPlaces(inc), 0);
});

test('a points table pays by position, the field-size scale by the size of the field', () => {
  const v1 = format('fast-four/v1'), inc = format('incremental/v1');
  assert.equal(positionPoints(v1, 'feature', 1, 12), 20);
  assert.equal(positionPoints(v1, 'feature', 17, 20), 0);
  assert.equal(positionPoints(v1, 'heat', 1, 12), 0);
  assert.equal(positionPoints(v1, 'qualifying', 4, 12), 1);
  assert.equal(positionPoints(inc, 'feature', 1, 9), 9);
  assert.equal(positionPoints(inc, 'feature', 9, 9), 1);
  assert.equal(positionPoints(inc, 'qualifying', 1, 9), 0);
  // Unranked: no position, no points.
  assert.equal(positionPoints(v1, 'feature', null, 12), 0);
});

test('AI cars and no-shows are removed and the rest ranked again from first', async () => {
  // The sample event has AI cars in every session.
  const { raw } = await rawOf(86498933);
  const feature = raw.sessions.find((s) => s.name === 'FEATURE');
  assert.ok(feature.entries.some((e) => e.ai), 'the sample has AI cars');
  const rows = classify(feature);
  assert.ok(rows.every((r) => !r.entry.ai && r.entry.laps > 0));
  assert.deepEqual(rows.map((r) => r.finish), rows.map((_, i) => i + 1));
  // The leader of the classification is zero behind, whoever led on track.
  assert.equal(rows[0].gap, 0);
});

test('a driver can skip a session and still be classified in another', async () => {
  // Sebring: nine drivers turned a lap in practice, ten qualified and raced.
  const { raw } = await rawOf(88888269);
  const out = processEvent(raw, { format: format('fast-four/v1') });
  const count = (name) => out.sessions.find((s) => s.name === name).rows.length;
  assert.equal(count('PRACTICE'), 9);
  assert.equal(count('QUALIFY'), 10);
  assert.equal(count('FEATURE'), 10);
  // Nobody completed a lap of the warmup, so nobody is classified in it.
  assert.equal(count('WARMUP'), 0);
});

test('Fast Four v1 on a round with a heat: qualifying, feature and one lap-led bonus per driver', async () => {
  const { raw } = await rawOf(88714493);
  const out = processEvent(raw, { format: format('fast-four/v1') });
  assert.deepEqual(kinds(out.sessions), ['practice', 'qualifying', 'heat', 'feature']);
  const q = out.sessions[1], heat = out.sessions[2], feature = out.sessions[3];
  assert.deepEqual(q.rows.slice(0, 5).map((r) => r.points), [7, 5, 3, 1, 0]);
  // The heat pays no finishing points; all it can pay is the lap-led bonus.
  assert.ok(heat.rows.every((r) => r.points === r.lapLedBonus));
  assert.equal(feature.rows[0].points - feature.rows[0].lapLedBonus, 20);
  // The bonus is paid once per event, in the earliest race the driver led.
  const bonus = new Map();
  for (const s of out.sessions) for (const r of s.rows) if (r.lapLedBonus) bonus.set(r.entry.custId, (bonus.get(r.entry.custId) ?? 0) + 1);
  assert.ok(bonus.size > 0);
  assert.ok([...bonus.values()].every((n) => n === 1));
  for (const r of feature.rows) if (r.lapLedBonus) assert.ok(!heat.rows.some((h) => h.entry.custId === r.entry.custId && h.entry.lapsLed > 0));
  assert.equal(paid(out.sessions), 154);
});

test('an event with no heat: the one race is the feature, and the format pays as usual', async () => {
  const { raw } = await rawOf(89399910);   // Round 5, Road America
  const out = processEvent(raw, { format: format('fast-four/v1') });
  assert.deepEqual(kinds(out.sessions), ['practice', 'qualifying', 'feature']);
  assert.ok(!out.sessions.some((s) => s.kind === 'heat'));
  assert.deepEqual(out.sessions[1].rows.slice(0, 4).map((r) => r.points), [7, 5, 3, 1]);
  const feature = out.sessions[2];
  assert.equal(feature.rows.length, 13);
  assert.equal(feature.rows[0].points - feature.rows[0].lapLedBonus, 20);
  assert.equal(paid(out.sessions), 159);
});

test('what each event pays under Fast Four v1', async () => {
  const want = { 86498933: 109, 88714493: 154, 88888269: 146, 89058005: 162, 89227314: 163, 89399910: 159, 89569309: 155 };
  for (const [id, total] of Object.entries(want)) {
    const { raw } = await rawOf(id);
    assert.equal(paid(processEvent(raw, { format: format('fast-four/v1') }).sessions), total, `event ${id}`);
  }
});

test('Incremental on the Long Beach single session: nine classified, 9 down to 1, nothing else', async () => {
  const { raw } = await rawOf(90244665);
  const out = processEvent(raw, { format: format('incremental/v1') });
  assert.deepEqual(kinds(out.sessions), ['practice', 'qualifying', 'feature']);
  assert.deepEqual(out.sessions[2].rows.map((r) => r.points), [9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.ok(out.sessions[1].rows.every((r) => r.points === 0), 'qualifying pays nothing');
  assert.ok(out.sessions.every((s) => s.rows.every((r) => r.lapLedBonus === 0)), 'no lap-led bonus');
  assert.equal(paid(out.sessions), 45);
});

test('Incremental pays a heat nothing: a heat pays no finishing points', async () => {
  const { raw } = await rawOf(88714493);
  const out = processEvent(raw, { format: format('incremental/v1') });
  assert.ok(out.sessions.find((s) => s.kind === 'heat').rows.every((r) => r.points === 0));
  assert.deepEqual(out.sessions.find((s) => s.kind === 'feature').rows.map((r) => r.points), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
});

test('the processed graph adds to the raw graph and changes nothing in it', async () => {
  const { triples, raw } = await rawOf(89569309);
  const before = toNTriples(triples);
  const season = 'https://analogracingclub.com/id/season/fall-2026';
  const out = processEvent(raw, { format: format('fast-four/v1'), season });
  assert.equal(toNTriples(triples), before);
  const p = index(out.triples);
  assert.equal(p.link(raw.iri, arc('season')), season);
  assert.equal(p.link(raw.iri, arc('pointsFormat')), format('fast-four/v1').iri);
  assert.equal(p.link(raw.sessions.find((s) => s.name === 'HEAT 1').iri, arc('sessionKind')), con('heat'));
  // Only terms the ontology declares.
  const declared = new Set([...readFileSync(new URL('../vocab/ontology.ttl', import.meta.url), 'utf8').matchAll(/^arc:(\w+) a owl:/gm)].map((m) => m[1]));
  const used = new Set(out.triples.map((t) => t.p.split('#')[1]));
  assert.deepEqual([...used].filter((t) => !declared.has(t)), []);
  // Reading both graphs back gives the same sessions processing produced.
  const back = readProcessedEvent(triples, out.triples);
  assert.equal(back.season, season);
  assert.deepEqual(back.sessions.map((s) => [s.kind, s.rows.map((r) => [r.entry.custId, r.finish, r.start, r.gap, r.points, r.lapLedBonus])]),
    out.sessions.map((s) => [s.kind, s.rows.map((r) => [r.entry.custId, r.finish, r.start, r.gap, r.points, r.lapLedBonus])]));
});

test('every event file in data/ processes under every format', async () => {
  const files = readdirSync(new URL('../data/', import.meta.url)).filter((n) => /^eventresult-\d+\.json$/.test(n));
  for (const name of files) {
    const { raw } = await rawOf(name.match(/\d+/)[0]);
    for (const f of formats) {
      const out = processEvent(raw, { format: f });
      for (const s of out.sessions) {
        const ranked = s.rows.filter((r) => r.finish != null);
        assert.deepEqual(ranked.map((r) => r.finish), ranked.map((_, i) => i + 1), `${name} ${s.name}: positions run from 1 with no gaps`);
        assert.ok(s.rows.every((r) => Number.isInteger(r.points) && r.points >= 0));
      }
    }
  }
});

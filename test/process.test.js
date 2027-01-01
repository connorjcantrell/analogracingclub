import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { lift } from '../src/lib/server/lift/index.js';
import { fromNTriples, toNTriples, arc, con, index } from '../src/lib/server/graph/terms.js';
import { sessionKind, readRawEvent, classify, processEvent, readProcessedEvent, positionPoints, gridInverted } from '../src/lib/server/process/event.js';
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
  assert.deepEqual(formats.map((f) => f.id), ['fast-four/v0', 'fast-four/v1', 'fast-four/v2', 'incremental/v1', 'unscored/v1']);
  const v0 = format('fast-four/v0'), v1 = format('fast-four/v1'), v2 = format('fast-four/v2'), inc = format('incremental/v1'), none = format('unscored/v1');
  // v0 is v1's table before the lap-led bonus; Unscored pays nothing at all.
  assert.deepEqual(v0.tables, v1.tables);
  assert.deepEqual(v0.forInversion, ['qualifying']);
  assert.equal(v0.lapLedBonus, 0);
  assert.deepEqual([none.tables, none.fieldSize, none.lapLedBonus], [{}, [], 0]);
  assert.equal(qualifyingPlaces(none), 0);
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

test('no-shows are removed and the rest ranked again from first', async () => {
  const { raw } = await rawOf(86498933);
  const feature = raw.sessions.find((s) => s.name === 'FEATURE');
  const rows = classify(feature);
  assert.equal(rows.length, feature.entries.filter((e) => e.laps > 0).length);
  assert.ok(rows.every((r) => r.entry.laps > 0));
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

test('an event with no heat: the one race is the feature; it started in qualifying order, so qualifying pays nothing', async () => {
  const { raw } = await rawOf(89399910);   // Round 5, Road America
  const out = processEvent(raw, { format: format('fast-four/v1') });
  assert.deepEqual(kinds(out.sessions), ['practice', 'qualifying', 'feature']);
  assert.ok(!out.sessions.some((s) => s.kind === 'heat'));
  // The feature gridded in qualifying order: no invert took a place from anyone.
  assert.equal(out.sessions[1].inverted, false);
  assert.deepEqual(out.sessions[1].rows.slice(0, 4).map((r) => r.points), [0, 0, 0, 0]);
  const feature = out.sessions[2];
  assert.equal(feature.rows.length, 13);
  assert.equal(feature.rows[0].points - feature.rows[0].lapLedBonus, 20);
  assert.equal(paid(out.sessions), 143);
});

test('qualifying points are paid only when the race after qualifying starts from an inverted grid', async () => {
  // A round with a heat: the heat started inverted, so the Fast Four are paid.
  const { raw, triples } = await rawOf(88714493);
  const out = processEvent(raw, { format: format('fast-four/v1') });
  const qualifying = out.sessions.find((s) => s.kind === 'qualifying');
  assert.equal(qualifying.inverted, true);
  assert.deepEqual(qualifying.rows.slice(0, 5).map((r) => r.points), [7, 5, 3, 1, 0]);
  // Only a qualifying session says so, and the processed graph carries it.
  assert.deepEqual(out.sessions.filter((s) => s.inverted != null).map((s) => s.kind), ['qualifying']);
  const back = readProcessedEvent(triples, out.triples);
  assert.deepEqual(back.sessions.map((s) => s.inverted), out.sessions.map((s) => s.inverted ?? null));

  // The rule is the format's own: only a table the format defines as points for inversion waits for
  // an invert. The same table without that says pays whatever the grid was.
  const road = (await rawOf(89399910)).raw;
  assert.deepEqual(format('fast-four/v1').forInversion, ['qualifying']);
  assert.deepEqual(format('incremental/v1').forInversion, []);
  const plain = processEvent(road, { format: { ...format('fast-four/v1'), forInversion: [] } });
  assert.equal(plain.sessions[1].inverted, false);
  assert.deepEqual(plain.sessions[1].rows.slice(0, 4).map((r) => r.points), [7, 5, 3, 1]);

  // The rule itself, on rows: the drivers who ran both sessions, in qualifying order.
  const row = (custId, finish, start) => ({ entry: { custId }, finish, start });
  const qual = [row(1, 1), row(2, 2), row(3, 3), row(4, 4)];
  assert.equal(gridInverted(qual, [row(1, 1, 1), row(2, 2, 2), row(3, 3, 3), row(4, 4, 4)]), false);
  assert.equal(gridInverted(qual, [row(1, 1, 4), row(2, 2, 3), row(3, 3, 2), row(4, 4, 1)]), true);
  // A pole-sitter who missed the race does not read as an invert, and no race is no invert.
  assert.equal(gridInverted(qual, [row(2, 1, 1), row(3, 2, 2), row(4, 3, 3)]), false);
  assert.equal(gridInverted(qual, []), false);
  // A driver who did not qualify and starts last changes nothing.
  assert.equal(gridInverted(qual, [row(1, 1, 1), row(2, 2, 2), row(9, 5, 5), row(3, 3, 3), row(4, 4, 4)]), false);
});

test('what each event pays under Fast Four v1', async () => {
  // The sample (86498933) ran with computer-driven cars, which are classified and paid like any entry.
  const want = { 86498933: 163, 88714493: 154, 88888269: 146, 89058005: 162, 89227314: 163, 89399910: 143, 89569309: 155 };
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

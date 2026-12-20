import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { eventOf, flatten, lift } from '../src/lib/server/lift/index.js';

// The sample event file: one event, five sessions, fourteen entrants (eight of
// them AI cars) in each.
const file = JSON.parse(readFileSync(new URL('../data/eventresult-86498933.json', import.meta.url), 'utf8'));
const event = file.data;
const rows = event.session_results.flatMap((s) => s.results.map((r) => ({ ...r, session: s.simsession_number })));

const ARC = 'https://analogracingclub.com/ns#';
const ID = 'https://analogracingclub.com/id/';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const parse = (line) => {
  const m = /^<([^>]+)> <([^>]+)> (.+) \.$/.exec(line);
  assert.ok(m, `not an N-Triples line: ${line}`);
  return { s: m[1], p: m[2], o: m[3] };
};
const lit = (value, type) => `"${value}"^^<http://www.w3.org/2001/XMLSchema#${type}>`;

test('an upload that is not an event file is refused', () => {
  assert.throws(() => eventOf({ hello: 'world' }), /not an iRacing event file/);
  assert.throws(() => eventOf(null), /not an iRacing event file/);
});

test('an event is found with or without iRacing\'s download wrapper', () => {
  assert.equal(eventOf(file).subsession_id, 86498933);
  assert.equal(eventOf(event).subsession_id, 86498933);
});

test('flatten gives every row the keys of its event and session', () => {
  const flat = flatten(event);
  assert.equal(flat.event.length, 1);
  assert.equal(flat.sessions.length, event.session_results.length);
  assert.equal(flat.entries.length, rows.length);
  for (const e of flat.entries) {
    assert.equal(e.subsession_id, 86498933);
    assert.equal(typeof e.simsession_number, 'number');
    assert.equal(e.driver_cust_id, e.ai ? null : e.cust_id);
  }
});

test('lift writes the event as iRacing reported it', async () => {
  const { eventId, triples } = await lift(file);
  assert.equal(eventId, 86498933);
  const t = triples.map(parse);
  const has = (s, p, o) => t.some((x) => x.s === s && x.p === p && x.o === o);
  const typed = (cls) => t.filter((x) => x.p === TYPE && x.o === `<${ARC}${cls}>`).map((x) => x.s);

  assert.deepEqual(typed('Event'), [`${ID}event/86498933`]);
  assert.equal(typed('Session').length, event.session_results.length);
  assert.equal(typed('Entry').length, rows.length);
  assert.deepEqual(typed('Layout'), [`${ID}layout/${event.track.track_id}`]);

  // Only people get a driver link; an AI car's entry says it is one.
  const people = rows.filter((r) => r.ai !== true);
  assert.equal(t.filter((x) => x.p === `${ARC}driver`).length, people.length);
  const ai = rows.find((r) => r.ai === true);
  const aiEntry = `${ID}event/86498933/session/${ai.session}/driver/${ai.cust_id}`;
  assert.ok(has(aiEntry, `${ARC}aiCar`, lit('true', 'boolean')));
  assert.ok(!t.some((x) => x.s === aiEntry && x.p === `${ARC}driver`));

  // Nothing is adjusted: positions still count from 0 and -1 still means none.
  const feature = `${ID}event/86498933/session/0`;
  const winner = event.session_results.find((s) => s.simsession_number === 0).results.find((r) => r.finish_position === 0);
  assert.ok(has(`${feature}/driver/${winner.cust_id}`, `${ARC}finishingPosition`, lit(0, 'integer')));
  const noGap = rows.find((r) => r.interval === -1);
  assert.ok(has(`${ID}event/86498933/session/${noGap.session}/driver/${noGap.cust_id}`, `${ARC}gap`, lit(-1, 'integer')));

  // RMLMapper and Morph-KGC give the same 1,118 triples from this mapping.
  assert.equal(triples.length, 1118);
});

// Every event file kept in data/: the sample above and the six rounds of the
// autumn 2026 championship. One of those rounds has no heat and three have a
// warmup, so between them they cover every session layout seen so far.
const dataDir = new URL('../data/', import.meta.url);
const eventFiles = readdirSync(dataDir).filter((name) => /^eventresult-\d+\.json$/.test(name)).sort();
const declared = new Set([...readFileSync(new URL('../vocab/ontology.ttl', import.meta.url), 'utf8').matchAll(/^arc:(\w+) a owl:/gm)].map((m) => m[1]));

test('the test set holds the sample, the six championship rounds and the Long Beach single session', () => {
  assert.equal(eventFiles.length, 8);
});

for (const name of eventFiles) {
  test(`${name} lifts whole, using only declared terms`, async () => {
    const parsed = JSON.parse(readFileSync(new URL(name, dataDir), 'utf8'));
    const ev = eventOf(parsed);
    const entries = ev.session_results.flatMap((s) => s.results);
    const { eventId, triples } = await lift(parsed);
    const t = triples.map(parse);
    const typed = (cls) => t.filter((x) => x.p === TYPE && x.o === `<${ARC}${cls}>`).length;
    const links = (prop) => t.filter((x) => x.p === `${ARC}${prop}`).length;

    assert.equal(eventId, ev.subsession_id);
    assert.equal(typed('Event'), 1);
    assert.equal(typed('Session'), ev.session_results.length);
    assert.equal(typed('Entry'), entries.length);
    assert.equal(links('session'), ev.session_results.length);
    assert.equal(links('entry'), entries.length);
    assert.equal(links('driver'), entries.filter((r) => r.ai !== true).length);

    const used = new Set();
    for (const { p, o } of t) {
      if (p.startsWith(ARC)) used.add(p.slice(ARC.length));
      if (p === TYPE && o.startsWith(`<${ARC}`)) used.add(o.slice(ARC.length + 1, -1));
    }
    assert.deepEqual([...used].filter((term) => !declared.has(term)), []);
  });
}

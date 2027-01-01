// The same pipeline against a real stack: Fluree and the file store over HTTP.
// It is skipped unless STACK_TEST=1, since it needs both running:
//
//   docker compose up -d fluree store
//   npm run test:stack
//
// It reads FLUREE_URL, STORE_ENDPOINT, STORE_ACCESS_KEY and STORE_SECRET_KEY
// (see .env.example) and writes to a ledger of its own, named for the run, so
// it never touches the site's ledger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useGraph, flureeGraph, graph } from '../src/lib/server/graph/index.js';
import { useStore, s3Store, sha256 } from '../src/lib/server/store/index.js';
import { graphs, arc, con, index } from '../src/lib/server/graph/terms.js';
import { forgetSnapshot } from '../src/lib/server/read/index.js';
import { getSeries, listDrivers } from '../src/lib/server/api/queries.js';
import { computeStandings } from '../src/lib/server/standings/index.js';
import { computeStake } from '../src/lib/server/stake/index.js';
import { originalFile } from '../src/lib/server/upload/index.js';
import { listPointsFormats } from '../src/lib/server/points/index.js';
import { loadConcepts, readConcepts } from '../src/lib/server/concepts/index.js';
import { glossary } from '../src/lib/server/api/queries.js';
import { setUpClub, uploadRound, uploadLongBeach, eventFile, ROUNDS, LONG_BEACH, liveStandings, standingsAsUploadedNow, standingsRow } from './helpers/club.js';

const on = process.env.STACK_TEST === '1';
const ledger = `arc-test-${Date.now().toString(36)}:main`;

test('the stack answers', { skip: !on }, async () => {
  useGraph(flureeGraph({ ledger }));
  useStore(s3Store());
  forgetSnapshot();
  assert.equal(await graph().health(), true, 'Fluree /health');
  assert.equal(await graph().version(), 0, 'a new ledger starts at 0');
});

test('seven uploads through Fluree and the file store', { skip: !on }, async () => {
  await setUpClub();
  assert.deepEqual((await listPointsFormats()).map((f) => f.id), ['fast-four/v1', 'fast-four/v2', 'incremental/v1']);
  for (let round = 1; round <= 6; round += 1) {
    const summary = await uploadRound(round);
    assert.equal(summary.eventId, ROUNDS[round - 1]);
    const c = await getSeries('fall-2026');
    assert.deepEqual([c.roundsUploaded, c.complete], [round, round === 6]);
  }
  assert.equal((await uploadLongBeach()).season, 'winter-26-27');
});

test('Fluree gives back what was written, with its datatypes', { skip: !on }, async () => {
  const raw = index(await graph().getGraph(graphs.raw(LONG_BEACH)));
  const event = raw.typed(arc('Event'))[0];
  assert.equal(raw.number(event, arc('iracingId')), LONG_BEACH);
  assert.equal(raw.text(event, arc('startTime')), '2026-11-20T01:45:31Z');
  assert.equal(raw.size, 460);
  const processed = index(await graph().getGraph(graphs.processed(LONG_BEACH)));
  const feature = raw.links(event, arc('session')).find((s) => raw.text(s, arc('sessionName')) === 'RACE');
  assert.equal(processed.link(feature, arc('sessionKind')), con('feature'));
  const points = raw.links(feature, arc('entry')).map((e) => processed.number(e, arc('points'))).sort((a, b) => b - a);
  assert.deepEqual(points, [9, 8, 7, 6, 5, 4, 3, 2, 1]);
  // A graph nobody has written reads as empty.
  assert.deepEqual(await graph().getGraph(graphs.raw(1)), []);
});

test('uploading again commits nothing', { skip: !on }, async () => {
  const before = await graph().version();
  await uploadRound(3);
  assert.equal(await graph().version(), before);
});

test('standings from Fluree match the live site, but for the qualifying points Round 5 paid before the invert rule', { skip: !on }, async () => {
  const st = await computeStandings({ seriesSlug: 'fall-2026' });
  const live = liveStandings();
  const want = standingsAsUploadedNow();
  assert.equal(st.standings.length, live.length);
  st.standings.forEach((row, i) => assert.deepEqual(standingsRow(row), want[i], `place ${i + 1}`));
});

test('stake from Fluree', { skip: !on }, async () => {
  const fall = await computeStake({ seasonSlug: 'fall-2026' });
  assert.equal(fall.pool, 1078);
  const winter = await computeStake({ seasonSlug: 'winter-26-27' });
  assert.equal(winter.pool, 45);
  assert.deepEqual(winter.drivers.slice(0, 3).map((d) => [d.displayName, d.stake]), [['Connor Cantrell', 26.6], ['Chad Bremer', 20.7], ['Grant Hughes4', 15.8]]);
  assert.equal((await listDrivers()).length, 22);
});

test('the file store gives the original file back, byte for byte', { skip: !on }, async () => {
  const bytes = eventFile(LONG_BEACH);
  const back = await originalFile(LONG_BEACH);
  assert.equal(back.key, `${sha256(bytes)}.json`);
  assert.equal(Buffer.compare(back.bytes, bytes), 0);
});

test('the concept graph is stored in Fluree, labels and language tags intact', { skip: !on }, async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(new URL('./fixtures/concepts-from-rune.ttl', import.meta.url), 'utf8');
  assert.equal(await loadConcepts({ text }), 130);
  const before = await graph().version();
  await loadConcepts({ text });
  assert.equal(await graph().version(), before, 'an unchanged graph commits nothing');
  const triples = await graph().getGraph(graphs.concepts);
  // Everything Rune served is there, with every label and definition still tagged as English.
  const { parseTurtle } = await import('../src/lib/server/concepts/index.js');
  const inFile = parseTurtle(text);
  assert.equal(triples.length, inFile.length);
  assert.equal(triples.filter((t) => t.o.lang === 'en').length, inFile.filter((t) => t.o.lang === 'en').length);
  assert.ok(triples.length > 1700 && triples.filter((t) => t.o.lang === 'en').length > 380);
  const stake = readConcepts(triples).get('stake');
  assert.equal(stake.label, 'Stake');
  assert.ok(stake.related.includes('stake-points'));
  const terms = await glossary(['stake', 'heat']);
  assert.match(terms.stake.definition, /^A driver's share of all points paid in a season/);
  assert.match(terms.heat.definition, /Not every event has a heat\.$/);
});

test('polls through Fluree: a car poll with a follow-on poll, and schedule polls for rounds 1 and 7', { skip: !on }, async () => {
  const { useClock, forgetPolls, createPoll, saveBallot, pollsFor, putOnSchedule, readBallots } = await import('../src/lib/server/poll/index.js');
  const { createChampionship } = await import('../src/lib/server/club/championships.js');
  const at = (iso) => useClock(() => new Date(iso));
  const see = async (slug) => (await pollsFor({ admin: true })).find((p) => p.slug === slug);
  forgetPolls();
  at('2026-12-21T20:00:00.000Z');
  await createChampionship({ slug: 'winter-series', name: 'Winter Series', season: 'winter-26-27', pointsFormat: 'fast-four/v2', rounds: 6 });

  // Eight cars to three, then a follow-on poll made once the first has closed.
  const cars = ['Supercar Gen 3', "'87 Stock Car", 'Lotus 49', 'Lotus 79', 'Skip Barber', 'Legends Coupe', 'Late Model Stock', 'Street Stock'];
  const made = await createPoll({ kind: 'car-poll', name: 'Winter car poll', options: cars, winnerCount: 3, closesAt: '2026-12-27T20:00', stakeSeason: 'fall-2026' });
  assert.deepEqual(made.polls, ['winter-car-poll']);
  // The stake points came from Fluree's Fall 2026 stake and were written back whole.
  const paper = readBallots(await graph().getGraph(graphs.poll('winter-car-poll')));
  assert.equal(paper.holdings.size, 16);
  assert.equal([...paper.holdings.values()].reduce((a, b) => a + b, 0), 100);
  assert.equal(paper.holdings.get(74088), 20);
  // Several drivers save at the same moment: every ballot is kept.
  await Promise.all([[74088, { 'supercar-gen-3': 20 }], [118581, { 'lotus-49': 15 }], [17869, { 'lotus-79': 10 }], [37498, { '87-stock-car': 10 }], [1126243, { 'supercar-gen-3': 7 }]]
    .map(([custId, allocations]) => saveBallot('winter-car-poll', custId, allocations)));
  let p = await see('winter-car-poll');
  assert.deepEqual([p.status, p.ballots, p.placed, p.closesAt], ['open', 5, 62, '2026-12-28T04:00:00.000Z']);
  at('2026-12-28T04:00:00.000Z');
  p = await see('winter-car-poll');
  assert.deepEqual(p.result.winners.map((w) => [w.label, w.points]), [['Supercar Gen 3', 27], ['Lotus 49', 15], ["'87 Stock Car", 10]]);
  at('2026-12-29T20:00:00.000Z');
  await createPoll({ kind: 'car-poll', name: 'Winter car poll, final', shortlistOf: 'winter-car-poll', winnerCount: 1, closesAt: '2027-01-03T20:00', stakeSeason: 'fall-2026' });
  const final = await see('winter-car-poll-final');
  assert.deepEqual(final.options.map((o) => o.label), ['Supercar Gen 3', 'Lotus 49', "'87 Stock Car"]);
  assert.deepEqual([final.status, final.ballots, final.admin.tally.map((r) => r.points)], ['open', 0, [0, 0, 0]]);
  await saveBallot('winter-car-poll-final', 74088, { 'lotus-49': 20 });
  await saveBallot('winter-car-poll-final', 37498, { '87-stock-car': 10 });
  at('2027-01-04T04:00:00.000Z');
  assert.deepEqual((await see('winter-car-poll-final')).result.winners.map((w) => w.label), ['Lotus 49']);

  // Rounds 1 and 7 of seven, at the same time: the same track cannot take both.
  at('2027-01-05T20:00:00.000Z');
  const ends = await createPoll({ kind: 'schedule-poll', name: 'Winter schedule, round 1', options: ['Lime Rock - Classic', 'Sebring - Club', 'Road America'], championship: 'winter-series', roundCount: 7, rounds: '1', closesAt: '2027-01-10T20:00', stakeSeason: 'fall-2026' });
  const last = await createPoll({ kind: 'schedule-poll', name: 'Winter schedule, round 7', options: ['Lime Rock - Classic', 'Sebring - Club', 'Road America'], championship: 'winter-series', roundCount: 7, rounds: '7', closesAt: '2027-01-10T20:00', stakeSeason: 'fall-2026' });
  assert.deepEqual([...ends.polls, ...last.polls], ['winter-schedule-round-1', 'winter-schedule-round-7']);
  await saveBallot('winter-schedule-round-1', 74088, { 'road-america': 20 });
  await saveBallot('winter-schedule-round-1', 118581, { 'sebring-club': 15 });
  await saveBallot('winter-schedule-round-7', 74088, { 'road-america': 20 });
  await saveBallot('winter-schedule-round-7', 118581, { 'road-america': 15 });
  at('2027-01-11T04:00:00.000Z');
  const [r1, r7] = [await see('winter-schedule-round-1'), await see('winter-schedule-round-7')];
  assert.equal(r1.group, r7.group);
  assert.deepEqual([r1.result.winners.map((w) => w.label), r7.result.winners.map((w) => w.label)], [['Sebring - Club'], ['Road America']]);
  await putOnSchedule('winter-schedule-round-1');
  await putOnSchedule('winter-schedule-round-7');
  forgetSnapshot();
  const c = await getSeries('winter-series');
  assert.deepEqual([c.roundsSpecified, c.schedule[0].track, c.schedule[6].track], [7, 'Sebring - Club', 'Road America']);
  useClock(null);
  console.log(`      reads asked again during this run: ${graph().stats.reread}`);
});

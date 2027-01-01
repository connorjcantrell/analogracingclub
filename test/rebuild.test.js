// The rebuild, end to end, with the graph and the file store held in memory:
// upload, championship status, results, standings and stake over the test set
// in data/ (the six rounds of Fall 2026 and the Long Beach single session).
// test/stack.test.js runs the same pipeline against a real Fluree and file store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useGraph, memoryGraph, graph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore, store, sha256 } from '../src/lib/server/store/index.js';
import { graphs, arc, index } from '../src/lib/server/graph/terms.js';
import { forgetSnapshot, snapshot } from '../src/lib/server/read/index.js';
import { getSeries, listSubsessions, listDrivers } from '../src/lib/server/api/queries.js';
import { computeStandings } from '../src/lib/server/standings/index.js';
import { computeStake } from '../src/lib/server/stake/index.js';
import { resultsIndex, resultEvent } from '../src/lib/server/results.js';
import { championship as championshipCard, latestResult } from '../src/lib/server/home.js';
import { uploadEvent, removeEvent, originalFile, reprocessAll } from '../src/lib/server/upload/index.js';
import { updateChampionship, deleteChampionship } from '../src/lib/server/club/championships.js';
import { deleteSeason, updateSeason, seasonDate } from '../src/lib/server/season.js';
import { setUpClub, uploadRound, uploadLongBeach, eventFile, ROUNDS, NO_HEAT_ROUND, LONG_BEACH, liveStandings, standingsAsUploadedNow, ROUND_5_WITHOUT_QUALIFYING_POINTS, standingsRow } from './helpers/club.js';

// Every test starts from an empty graph and an empty file store.
async function fresh() {
  useGraph(memoryGraph());
  useStore(memoryStore());
  forgetSnapshot();
  await setUpClub();
}
const status = async () => { const c = await getSeries('fall-2026'); return [c.roundsUploaded, c.roundsSpecified, c.complete, c.status]; };
const by = (rows, custId) => rows.find((r) => r.custId === custId);
const NICK = 74088, CONNOR = 37498;

test('a championship is complete when every round it specifies is uploaded, and not before', async () => {
  await fresh();
  assert.deepEqual(await status(), [0, 6, false, 'active']);
  for (let round = 1; round <= 6; round += 1) {
    await uploadRound(round);
    assert.deepEqual(await status(), [round, 6, round === 6, round === 6 ? 'complete' : 'active'], `after round ${round}`);
  }
});

test('partial completion: rounds can arrive in any order, and the standings stand after whatever is uploaded', async () => {
  await fresh();
  // Nothing uploaded: no standings rows, every scheduled round listed.
  let st = await computeStandings({ seriesSlug: 'fall-2026' });
  assert.deepEqual(st.rounds, [1, 2, 3, 4, 5, 6]);
  assert.equal(st.standings.length, 0);
  assert.equal(st.latest, null);

  // Round 3 first, then round 1: two of six.
  await uploadRound(3);
  await uploadRound(1);
  assert.deepEqual(await status(), [2, 6, false, 'active']);
  st = await computeStandings({ seriesSlug: 'fall-2026' });
  assert.deepEqual(Object.keys(by(st.standings, NICK).rounds), ['1', '3']);
  assert.equal(st.latest.round, 3);
  // One dropped round applies as soon as two have run: Nick scored 23 and 26, so 23 is dropped.
  assert.equal(by(st.standings, NICK).total, 26);
  assert.deepEqual(by(st.standings, NICK).dropped, [1]);
  // A driver who missed one of the two rounds drops the round they missed.
  assert.equal(by(st.standings, CONNOR).total, 26);
  assert.deepEqual(by(st.standings, CONNOR).dropped, [1]);

  // The upcoming rounds are the ones with no event yet.
  const { upcoming } = await resultsIndex();
  assert.deepEqual(upcoming.map((r) => r.round), [2, 4, 5, 6]);
  // The homepage card says how far through the schedule the championship is.
  const card = await championshipCard();
  assert.equal(card.roundsRun, 2);
  assert.equal(card.roundsTotal, 6);
});

test('three of six: the standings after rounds 1 to 3', async () => {
  await fresh();
  for (const round of [1, 2, 3]) await uploadRound(round);
  const { standings } = await computeStandings({ seriesSlug: 'fall-2026' });
  // Round points as the live site has them; the lowest of the three is dropped.
  assert.deepEqual(by(standings, NICK).rounds, { 1: 23, 2: 26, 3: 26 });
  assert.equal(by(standings, NICK).total, 52);
  assert.deepEqual(by(standings, CONNOR).rounds, { 2: 15, 3: 26 });
  assert.equal(by(standings, CONNOR).total, 41);
  assert.equal(standings[0].custId, NICK);
});

test('six of six: the standings match the live site column for column, but for the qualifying points Round 5 paid before the invert rule', async () => {
  await fresh();
  for (let round = 1; round <= 6; round += 1) await uploadRound(round);
  const st = await computeStandings({ seriesSlug: 'fall-2026' });
  const live = liveStandings();
  assert.equal(st.standings.length, 20);
  assert.equal(live.length, 20);
  // See ROUND_5_WITHOUT_QUALIFYING_POINTS in helpers/club.js for the one difference and why.
  const want = standingsAsUploadedNow();
  st.standings.forEach((row, i) => assert.deepEqual(standingsRow(row), want[i], `place ${i + 1}`));
  assert.equal(want.filter((row, i) => row.join() !== live[i].join()).length, 4);
  // The four differences are exactly the Fast Four's 7, 5, 3 and 1, and nobody changes place.
  const fewer = Object.entries(ROUND_5_WITHOUT_QUALIFYING_POINTS).map(([custId, now]) => Number(live.find((l) => l[0] === custId)[5]) - Number(now[5]));
  assert.deepEqual(fewer.sort((a, b) => b - a), [7, 5, 3, 1]);
  assert.deepEqual(st.standings.map((r) => String(r.custId)), live.map((l) => l[0]));
  // The finale pays double: Nick's 26 at Knockhill counts 52.
  assert.equal(by(st.standings, NICK).rounds[6], 52);
});

test('a round with no heat is scored and shown like any other round, and without an invert its qualifying pays nothing', async () => {
  await fresh();
  const summary = await uploadRound(NO_HEAT_ROUND);
  assert.equal(summary.track, 'Road America');
  const ev = await resultEvent(ROUNDS[NO_HEAT_ROUND - 1]);
  assert.deepEqual(ev.sub.simsessions.map((s) => s.kind), ['practice', 'qualifying', 'feature']);
  const { standings } = await computeStandings({ seriesSlug: 'fall-2026' });
  // Nick at Road America: the win (20) and a lap led (1). He took pole, but the feature started in
  // qualifying order, so the invert cost him nothing and qualifying paid nothing.
  assert.equal(ev.sub.simsessions[1].inverted, false);
  const nick = by(standings, NICK);
  assert.equal(nick.rounds[5], 21);
  assert.equal(nick.qualifying, 0);
  assert.equal(nick.poles, 1);
  assert.equal(nick.featureWins, 1);
  assert.equal(nick.sprintWins, 0);
  // Positions gained are measured from the feature grid when there is no heat.
  assert.equal(typeof nick.positionsGained, 'number');
});

test('uploading the same event again changes nothing', async () => {
  await fresh();
  await uploadRound(1);
  const before = await graph().version();
  const names = graph().graphNames().sort();
  const again = await uploadRound(1);
  assert.equal(await graph().version(), before, 'no new commit');
  assert.deepEqual(graph().graphNames().sort(), names);
  assert.equal(again.eventId, ROUNDS[0]);
  assert.equal(store().keys().length, 1);
});

test('the file is kept unchanged under its hash, and the graph says where it is', async () => {
  await fresh();
  const bytes = eventFile(ROUNDS[0]);
  const summary = await uploadRound(1);
  assert.equal(summary.file, `${sha256(bytes)}.json`);
  const back = await originalFile(ROUNDS[0]);
  assert.equal(Buffer.compare(back.bytes, bytes), 0, 'the original bytes come back');
  const files = index(await graph().getGraph(graphs.files));
  const file = files.typed(arc('EventFile'))[0];
  assert.equal(files.text(file, arc('contentHash')), sha256(bytes));
  assert.equal(files.text(file, arc('bucket')), 'events');
});

test('an upload that cannot be carried out is refused, and nothing is written', async () => {
  await fresh();
  const before = await graph().version();
  const refuse = (what, message) => assert.rejects(uploadEvent(eventFile(ROUNDS[0]), what), message);
  await refuse({ kind: 'championship-round', championship: 'nope', round: 1 }, /championship not found/);
  await refuse({ kind: 'championship-round', championship: 'fall-2026', round: 0 }, /round must be a whole number from 1/);
  await refuse({ kind: 'single-session', pointsFormat: 'made-up/v9' }, /needs a points format/);
  await refuse({ kind: 'special-event' }, /needs a points format/);
  await assert.rejects(uploadEvent(Buffer.from('{"not":"an event"}'), { kind: 'single-session', pointsFormat: 'incremental/v1' }), /not an iRacing event file/);
  await assert.rejects(uploadEvent(Buffer.from('not json'), { kind: 'single-session', pointsFormat: 'incremental/v1' }), /not JSON/);
  assert.equal(await graph().version(), before);
  assert.equal(store().keys().length, 0);
});

test('what the admin decides is allowed: a round off the schedule is recorded, with a note', async () => {
  await fresh();
  for (const round of [1, 2]) assert.deepEqual((await uploadRound(round)).notes, []);
  // The championship specifies six rounds; the admin uploads an event as round 7.
  const extra = await uploadEvent(eventFile(ROUNDS[2]), { kind: 'championship-round', championship: 'fall-2026', round: 7 });
  assert.equal(extra.notes.length, 1);
  assert.match(extra.notes[0], /Round 7 is not on the schedule of Fall 2026, which specifies 6 rounds/);
  // It counts in the standings and toward stake.
  const st = await computeStandings({ seriesSlug: 'fall-2026' });
  assert.deepEqual(st.rounds, [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(by(st.standings, NICK).rounds, { 1: 23, 2: 26, 7: 26 });
  assert.equal((await computeStake({ seasonSlug: 'fall-2026' })).steps.length, 3);
  // The schedule is still what the admin set, so the status counts only its rounds.
  assert.deepEqual(await status(), [2, 6, false, 'active']);
  assert.equal((await getSeries('fall-2026')).schedule.length, 6);
});

test('what the admin decides is allowed: two events in one round both count, with a note', async () => {
  await fresh();
  await uploadRound(1);
  const second = await uploadEvent(eventFile(ROUNDS[1]), { kind: 'championship-round', championship: 'fall-2026', round: 1 });
  assert.match(second.notes[0], /Round 1 of Fall 2026 now has 2 events: this one and 88714493/);
  // Nick scored 23 in the first event and 26 in the second.
  assert.equal(by((await computeStandings({ seriesSlug: 'fall-2026' })).standings, NICK).rounds[1], 49);
  assert.deepEqual(await status(), [1, 6, false, 'active']);
  // Uploading the first event again does not make a third: the round still has two.
  assert.match((await uploadRound(1)).notes[0], /now has 2 events: this one and 88888269/);
  assert.equal((await listSubsessions()).length, 2);
});

test('removing an event takes it out of status, standings and stake; its file stays', async () => {
  await fresh();
  for (const round of [1, 2]) await uploadRound(round);
  assert.equal(await removeEvent(ROUNDS[1]), true);
  assert.deepEqual(await status(), [1, 6, false, 'active']);
  assert.deepEqual((await computeStandings({ seriesSlug: 'fall-2026' })).rounds, [1, 2, 3, 4, 5, 6]);
  assert.equal((await listSubsessions()).length, 1);
  assert.equal(store().keys().length, 2);
  assert.equal(await removeEvent(ROUNDS[1]), false, 'already gone');
});

test('the Long Beach single session under Incremental: 45 points into the Winter 26/27 stake pool', async () => {
  await fresh();
  // A single session uploaded with no points format named follows Incremental.
  const summary = await uploadEvent(eventFile(LONG_BEACH), { kind: 'single-session' });
  assert.equal(summary.season, 'winter-26-27');
  assert.equal(summary.stakeSeason, 'winter-26-27');
  const ev = await resultEvent(LONG_BEACH);
  assert.equal(ev.kind, 'single');
  assert.equal(ev.sub.title, 'Long Beach Street Circuit');
  assert.equal(ev.sub.format, 'incremental/v1');
  assert.deepEqual(ev.sub.simsessions.find((s) => s.kind === 'feature').results.map((r) => r.points.total), [9, 8, 7, 6, 5, 4, 3, 2, 1]);
  const st = await computeStake({ seasonSlug: 'winter-26-27' });
  assert.equal(st.steps.length, 1);
  assert.equal(st.pool, 45);
  // Every driver has raced one of the season's events, where a firm stake needs two, so all are
  // provisional. A provisional stake is calculated like any other, at a multiplier fixed at 1.
  assert.ok(st.drivers.every((d) => !d.eligible && d.multiplier === 1));
  assert.equal(by(st.drivers, CONNOR).points, 9);
  assert.equal(by(st.drivers, CONNOR).stake, 20);
  assert.ok(Math.abs(st.drivers.reduce((a, d) => a + d.stake, 0) - 100) < 0.5);
  // A single session is in no championship.
  assert.deepEqual(await status(), [0, 6, false, 'active']);
});

test('stake: a season\'s events pay the pool, and only its own events make a stake firm', async () => {
  await fresh();
  for (let round = 1; round <= 6; round += 1) await uploadRound(round);
  await uploadLongBeach();

  // Fall 2026: six rounds, the finale doubled.
  const fall = await computeStake({ seasonSlug: 'fall-2026' });
  assert.equal(fall.steps.length, 6);
  assert.equal(fall.pool, 1078);
  assert.deepEqual(fall.steps.map((s) => s.round), [1, 2, 3, 4, 5, 6]);
  // Stake counts every point paid: nothing is dropped, so Nick holds 174 here against 153 in the standings.
  assert.equal(by(fall.drivers, NICK).points, 174);
  assert.equal(by(fall.drivers, NICK).stake, 19);
  assert.equal(by(fall.drivers, CONNOR).stake, 9.1);
  // The driver with the lowest rate sits at the top of the multiplier range, and nobody is outside it.
  assert.equal(Math.max(...fall.drivers.map((d) => d.multiplier)), 1.5);
  assert.ok(fall.drivers.every((d) => d.multiplier >= 0.5 && d.multiplier <= 1.5));
  assert.equal(fall.drivers.find((d) => d.multiplier === 1.5).displayName, 'Colton Tindle');
  // Four drivers raced one of the season's events, where a firm stake needs two, so provisional. Their
  // stake is calculated and in the share like anyone's, at a multiplier fixed at 1.
  const provisional = fall.drivers.filter((d) => !d.eligible);
  assert.deepEqual(provisional.map((d) => d.displayName).sort(), ['Alexander Stoker', 'Grant Hughes4', 'Ryan Long3', 'William Hammesfahr Jr']);
  assert.ok(provisional.every((d) => d.stake > 0 && d.multiplier === 1 && d.races === 1));
  // Long Beach ran after Fall 2026 closed, so it does not move the season's figures: Grant Hughes
  // raced it, and in Fall 2026 he has still run one race of the two he needed.
  assert.deepEqual(provisional.map((d) => d.entered), [1, 1, 1, 1]);
  // The whole field's stakes are shares of one whole (each is rounded to a tenth).
  assert.ok(Math.abs(fall.drivers.reduce((a, d) => a + d.stake, 0) - 100) < 0.5);

  // Winter 26/27: Long Beach alone pays. The Fall rounds open no gate in the new season, so after its
  // one event everyone is provisional: each stake is the plain share of the points, at 1.0x.
  const winter = await computeStake({ seasonSlug: 'winter-26-27' });
  assert.equal(winter.pool, 45);
  assert.deepEqual(winter.drivers.map((d) => [d.displayName, d.points, d.stake, d.eligible]), [
    ['Connor Cantrell', 9, 20, false],
    ['Grant Hughes4', 8, 17.8, false],
    ['Chad Bremer', 7, 15.6, false],
    ['Andrew Bowman4', 6, 13.3, false],
    ['Clint Dizney', 5, 11.1, false],
    ['Warren Rohloff', 4, 8.9, false],
    ['Lukas Bremer', 3, 6.7, false],
    ['Drake Mason', 2, 4.4, false],
    ['Bryce Dickman', 1, 2.2, false],
  ]);
  // Connor won Long Beach without an incident: the rate shows, and the multiplier waits at 1.
  assert.deepEqual([by(winter.drivers, CONNOR).multiplier, by(winter.drivers, CONNOR).fixed, by(winter.drivers, CONNOR).ipc], [1, true, 0]);
});

test('an event left out of stake pays no pool, and still counts for the standings', async () => {
  await fresh();
  await uploadEvent(eventFile(ROUNDS[0]), { kind: 'championship-round', championship: 'fall-2026', round: 1, stakeExcluded: true });
  assert.equal((await computeStake({ seasonSlug: 'fall-2026' })).pool, 0);
  assert.equal(by((await computeStandings({ seriesSlug: 'fall-2026' })).standings, NICK).rounds[1], 23);
  await uploadLongBeach({ stakeExcluded: true });
  assert.equal((await computeStake({ seasonSlug: 'winter-26-27' })).steps.length, 0);
});

test('an event belongs to the season its start time falls in, and moves when the season does', async () => {
  await fresh();
  await uploadRound(6);          // 23 October 2026, the last day of the Fall window
  await uploadLongBeach();       // 19 November 2026 Pacific
  const seasonOf = async (id) => (await listSubsessions()).find((d) => d.subsessionId === id).stakeSeason;
  assert.equal(await seasonOf(ROUNDS[5]), 'fall-2026');
  assert.equal(await seasonOf(LONG_BEACH), 'winter-26-27');
  // Winter now starts in December: Long Beach falls back into Fall's window.
  await updateSeason('winter-26-27', { startsAt: seasonDate('2026-12-01') });
  assert.equal(await seasonOf(LONG_BEACH), 'fall-2026');
  // With Fall deleted nothing covers either event.
  await deleteSeason('fall-2026');
  assert.equal(await seasonOf(ROUNDS[5]), null);
  assert.equal(await seasonOf(LONG_BEACH), null);
  assert.equal((await getSeries('fall-2026')).season, null);
});

test('a championship\'s points format can change, and every round is processed again', async () => {
  await fresh();
  await uploadRound(1);
  const total = async () => by((await computeStandings({ seriesSlug: 'fall-2026' })).standings, 118581).rounds[1];
  // Colton Tindle won the feature and led a lap: 20 + 1 under v1, 22 + 1 under v2.
  assert.equal(await total(), 21);
  await updateChampionship('fall-2026', { pointsFormat: 'fast-four/v2' });
  assert.equal(await total(), 23);
  await updateChampionship('fall-2026', { pointsFormat: 'fast-four/v1' });
  assert.equal(await total(), 21);
  assert.deepEqual(await reprocessAll(), { processed: 1 });
});

test('the schedule is the admin\'s to set at any time, and it decides when the championship is complete', async () => {
  await fresh();
  for (const round of [1, 2]) await uploadRound(round);
  await updateChampionship('fall-2026', { schedule: [{}, {}] });
  assert.deepEqual(await status(), [2, 2, true, 'complete']);
  await updateChampionship('fall-2026', { schedule: [{}, {}, {}] });
  assert.deepEqual(await status(), [2, 3, false, 'active']);
  // A round with an event can be taken off the schedule: the event stays and still counts.
  await updateChampionship('fall-2026', { schedule: [{}] });
  assert.deepEqual(await status(), [1, 1, true, 'complete']);
  assert.deepEqual(Object.keys(by((await computeStandings({ seriesSlug: 'fall-2026' })).standings, NICK).rounds), ['1', '2']);
});

test('the pages read one snapshot until something is written', async () => {
  await fresh();
  await uploadRound(1);
  const a = await snapshot(), b = await snapshot();
  assert.equal(a, b, 'the same snapshot while the ledger has not moved');
  await uploadRound(2);
  const c = await snapshot();
  assert.notEqual(c, a);
  assert.equal(c.docs.length, 2);
  assert.equal((await latestResult()).id, String(ROUNDS[1]));
});

test('the driver registry keeps every driver seen, under the name from their newest event', async () => {
  await fresh();
  await uploadRound(1);
  assert.equal((await listDrivers()).length, 12);
  await uploadRound(2);
  const drivers = await listDrivers();
  assert.ok(drivers.length >= 12);
  assert.ok(drivers.every((d) => Number.isInteger(d.custId) && d.displayName));
  // A driver stays once added, even when their only event is removed.
  const before = drivers.length;
  await removeEvent(ROUNDS[0]);
  assert.equal((await listDrivers()).length, before);
});

test('deleting a championship removes its rounds and leaves other events alone', async () => {
  await fresh();
  await uploadRound(1);
  await uploadLongBeach();
  assert.deepEqual(await deleteChampionship('fall-2026'), { events: 1 });
  assert.equal(await getSeries('fall-2026'), null);
  assert.deepEqual((await listSubsessions()).map((d) => d.subsessionId), [LONG_BEACH]);
});

test('the event page lists a heat only for an event that ran one', async () => {
  await fresh();
  await uploadRound(1);
  await uploadRound(NO_HEAT_ROUND);
  await uploadLongBeach();
  const sessionsOf = async (id) => (await resultEvent(id)).sub.eventType.sessions.map((s) => s.label);
  assert.deepEqual(await sessionsOf(ROUNDS[0]), ['Qualifying', 'Heat Race', 'Feature']);
  assert.deepEqual(await sessionsOf(ROUNDS[NO_HEAT_ROUND - 1]), ['Qualifying', 'Feature']);
  assert.deepEqual(await sessionsOf(LONG_BEACH), ['Qualifying', 'Race']);
});

// The driver profile: performance rank, cleanliness rank, stake and record,
// worked out from the real Fall 2026 championship (six rounds, in data/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useGraph, memoryGraph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { forgetSnapshot } from '../src/lib/server/read/index.js';
import { computeStake } from '../src/lib/server/stake/index.js';
import { computeStandings } from '../src/lib/server/standings/index.js';
import { driverProfile, profileOf, standingOf } from '../src/lib/server/profile/index.js';
import { setUpClub, uploadRound, uploadLongBeach } from './helpers/club.js';

const NB = 74088, CT = 118581, CC = 37498, DM = 1278997, WH = 602318;

test('ranks from a small season: most points first, lowest incidents per corner first, ties share a place', () => {
  const d = (custId, points, ipc, extra = {}) => ({
    custId, displayName: `Driver ${custId}`, points, ipc, multiplier: 1, fixed: false, eligible: true, stake: points, cleanest: false,
    races: 2, history: 5, entered: 5, path: [{ id: 'e1', finish: 1, earned: points, stake: points }, { id: 'e2', finish: null, earned: 0, stake: points }], ...extra,
  });
  const stake = {
    steps: [{ id: 'e1', round: 1, title: null, track: 'Lime Rock', date: '2026-09-18T02:00:00.000Z' }, { id: 'e2', round: null, title: 'Night race', track: 'Sebring', date: '2026-09-25T02:00:00.000Z' }],
    drivers: [d(1, 50, 0.03), d(2, 50, 0.01, { cleanest: true }), d(3, 20, 0.03), d(4, 10, 0.02, { fixed: true, eligible: false, stake: 7.5, history: 1, entered: 1 })],
  };
  const one = profileOf(stake, 1);
  // Level on 50 points with driver 2: both are first, and the next driver is third.
  assert.deepEqual(one.performance, { rank: 1, of: 4, points: 50 });
  assert.deepEqual(profileOf(stake, 2).performance.rank, 1);
  assert.deepEqual(profileOf(stake, 3).performance.rank, 3);
  // Three drivers have a calculated rate; the provisional one is not among them. 1 and 3 share second.
  assert.deepEqual(profileOf(stake, 2).cleanliness, { rank: 1, of: 3, ipc: 0.01, cleanest: true });
  assert.deepEqual([one.cleanliness.rank, profileOf(stake, 3).cleanliness.rank], [2, 2]);
  const four = profileOf(stake, 4);
  assert.deepEqual(four.cleanliness, { rank: null, of: 3, ipc: 0.02, races: 1, needed: 2, window: 8 });
  // A provisional stake is calculated like any other, but holds no rank until it is firm.
  assert.deepEqual(four.stake, { stake: 7.5, eligible: false, rank: null, of: 3, entered: 1, needed: 2, window: 8 });
  assert.equal(four.performance.rank, 4);
  // The record counts the events raced; the list is newest first and names each event.
  assert.deepEqual(one.record, { events: 2, wins: 1, top5: 1, top10: 1, best: 1 });
  assert.deepEqual(one.events.map((e) => [e.id, e.round, e.title, e.finish]), [['e2', null, 'Night race', null], ['e1', 1, null, 1]]);
  // A driver who took no part in the season has no profile for it.
  assert.equal(profileOf(stake, 99), null);
  assert.equal(profileOf({ drivers: [], steps: [] }, 1), null);
});

test('set up: Fall 2026 and Long Beach', async () => {
  useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot();
  await setUpClub();
  for (let r = 1; r <= 6; r += 1) await uploadRound(r);
  await uploadLongBeach();
});

test('a driver\'s profile for Fall 2026 agrees with the stake and standings pages', async () => {
  const stake = await computeStake({ seasonSlug: 'fall-2026' });
  const { profile, championships, season, drivers } = await driverProfile({ custId: NB, seasonSlug: 'fall-2026' });
  assert.deepEqual([season.slug, drivers], ['fall-2026', 20]);
  assert.equal(profile.displayName, 'Nick Beaver');
  // Most points paid in the season: first of twenty.
  assert.deepEqual(profile.performance, { rank: 1, of: 20, points: 174 });
  // Sixteen drivers have a calculated rate, and his is the fourth lowest.
  const rated = stake.drivers.filter((d) => !d.fixed && d.ipc != null);
  const mine = stake.drivers.find((d) => d.custId === NB);
  assert.equal(rated.length, 16);
  assert.deepEqual([profile.cleanliness.rank, profile.cleanliness.of], [1 + rated.filter((d) => d.ipc < mine.ipc).length, 16]);
  assert.equal(profile.cleanliness.rank, 4);
  assert.equal(profile.cleanliness.ipc, mine.ipc);
  // The largest stake in the season, as the stake page has it.
  assert.deepEqual([profile.stake.stake, profile.stake.rank, profile.stake.of, profile.stake.eligible], [stake.drivers[0].stake, 1, 16, true]);
  assert.equal(stake.drivers[0].custId, NB);
  // Six events, newest first, each with what it paid; they add up to his points.
  assert.equal(profile.events.length, 6);
  assert.deepEqual(profile.events.map((e) => e.round), [6, 5, 4, 3, 2, 1]);
  assert.equal(profile.events.reduce((a, e) => a + e.earned, 0), 174);
  assert.equal(profile.record.events, 6);
  // His place in the championship is his row in the standings.
  const standings = await computeStandings({ seriesSlug: 'fall-2026' });
  const i = standings.standings.findIndex((r) => r.custId === NB);
  assert.deepEqual(championships.map((c) => [c.slug, c.name, c.position, c.of, c.total]), [['fall-2026', 'Fall 2026', i + 1, 20, standings.standings[i].total]]);
  assert.deepEqual(standingOf(standings, NB).wins, standings.standings[i].wins);
  assert.equal(standingOf(standings, 99), null);
});

test('the cleanest and the roughest driver, and one who is still provisional', async () => {
  const clean = (await driverProfile({ custId: CT, seasonSlug: 'fall-2026' })).profile;
  assert.deepEqual([clean.cleanliness.rank, clean.cleanliness.of, clean.cleanliness.cleanest], [1, 16, true]);
  const rough = (await driverProfile({ custId: DM, seasonSlug: 'fall-2026' })).profile;
  assert.deepEqual([rough.cleanliness.rank, rough.cleanliness.cleanest], [16, false]);
  // Second on points, but fourth on stake: his stake is scaled down by his incidents.
  const cc = (await driverProfile({ custId: CC, seasonSlug: 'fall-2026' })).profile;
  assert.deepEqual([cc.performance.rank, cc.performance.points, cc.stake.rank], [2, 132, 4]);

  // One race of the club's last eight: his stake is calculated and shown, but it is provisional.
  const one = (await driverProfile({ custId: WH, seasonSlug: 'fall-2026' })).profile;
  assert.equal(one.cleanliness.rank, null);
  assert.deepEqual([one.cleanliness.needed, one.cleanliness.races, one.cleanliness.window], [2, 1, 8]);
  assert.deepEqual([one.stake.eligible, one.stake.rank, one.stake.entered], [false, null, 1]);
  assert.ok(one.stake.stake > 0);
  assert.equal(one.performance.of, 20);
});

test('each season has its own profile, and a season the driver missed has none', async () => {
  // Long Beach is Winter 26/27's only event so far.
  const winter = await driverProfile({ custId: CC, seasonSlug: 'winter-26-27' });
  assert.equal(winter.drivers, 9);
  assert.equal(winter.profile.events.length, 1);
  assert.equal(winter.profile.events[0].round, null);
  assert.deepEqual(winter.championships, []);
  const missed = await driverProfile({ custId: NB, seasonSlug: 'winter-26-27' });
  assert.equal(missed.profile, null);
});

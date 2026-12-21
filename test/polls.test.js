// Polls, end to end and in memory: the admin creates each poll through the
// same route the admin page calls, with the same request the page builds;
// drivers save ballots through the route the polls page calls; and the clock
// is moved to open and close the polls.
//
// The stake points come from the real Fall 2026 stake (six rounds, in
// data/). With 100 to share, the sixteen drivers who hold a firm stake hold some:
//
//   74088 20 · 118581 15 · 17869 10 · 37498 10 · 1126243 7 · 1142650 6 · 16632 6 · 886440 4
//   521647 4 · 449010 4 · 16324 3 · 1104294 3 · 59986 3 · 361658 2 · 249349 2 · 1278997 1
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { useGraph, memoryGraph, graph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { graphs, arc, NS, RDF_TYPE } from '../src/lib/server/graph/terms.js';
import { forgetSnapshot, snapshot } from '../src/lib/server/read/index.js';
import { createChampionship } from '../src/lib/server/club/championships.js';
import { computeStake } from '../src/lib/server/stake/index.js';
import { useClock, forgetPolls, readPolls, readBallots, createPoll } from '../src/lib/server/poll/index.js';
import { shareStakePoints, pollStatus, roundsOf, cleanAllocations, tally, winnersOf, placeTogether, placeRounds } from '../src/lib/server/poll/tally.js';
import { setUpClub, uploadRound, uploadLongBeach } from './helpers/club.js';

// The routes the pages call.
const admin = {
  polls: await import('../src/routes/api/admin/polls/+server.js'),
  poll: await import('../src/routes/api/admin/polls/[slug]/+server.js'),
  stakePoints: await import('../src/routes/api/admin/polls/[slug]/stake-points/+server.js'),
  schedule: await import('../src/routes/api/admin/polls/[slug]/schedule/+server.js'),
};
const site = {
  polls: await import('../src/routes/api/polls/+server.js'),
  ballot: await import('../src/routes/api/polls/[slug]/ballot/+server.js'),
};

/** Call a route handler as SvelteKit would, and read its JSON reply. */
async function call(handler, { method = 'GET', body, slug, account = null, search = '' } = {}) {
  const url = new URL(`http://arc.test/${search}`);
  const request = new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body == null ? undefined : JSON.stringify(body) });
  const res = await handler({ request, url, params: { slug }, locals: { account } });
  return { status: res.status, body: await res.json() };
}

const ADMIN = { id: 'a-admin', email: 'admin@example.com', privileges: ['admin'], driverId: null };
const driver = (custId) => ({ id: `a-${custId}`, email: `${custId}@example.com`, privileges: [], driverId: custId });
const [NB, CT, PN, CC, AB, AW, TK, BD, MO, ST, SB, CB, WR, RK, SAGE, DM] = [74088, 118581, 17869, 37498, 1126243, 1142650, 16632, 521647, 886440, 449010, 16324, 59986, 361658, 249349, 1104294, 1278997];
// Fall 2026's stake as 100 stake points: the sixteen drivers who hold it firmly. The four who ran one
// race are provisional, and a provisional stake is removed before it is spent.
const HOLDINGS = new Map([[NB, 20], [CT, 15], [PN, 10], [CC, 10], [AB, 7], [AW, 6], [TK, 6], [MO, 4], [BD, 4], [ST, 4], [SB, 3], [SAGE, 3], [CB, 3], [WR, 2], [RK, 2], [DM, 1]]);
const PROVISIONAL = 602318;   // William Hammesfahr Jr: one race of the club's last eight

/**
 * What the admin page sends when "Create poll" is pressed: the same body
 * createPoll() builds in src/routes/admin/polls/+page.svelte from its form.
 * Times are typed into date and time pickers, so they are on the club's clock.
 */
function adminCreates(form) {
  const schedule = form.kind === 'schedule-poll';
  return call(admin.polls.POST, {
    method: 'POST', account: ADMIN,
    body: {
      kind: form.kind, name: form.name.trim(), note: form.note?.trim() || undefined, opensAt: form.opensAt || undefined, closesAt: form.closesAt,
      stakeSeason: form.stakeSeason || undefined, stakePointsTotal: Number(form.stakeTotal ?? 100),
      ...(form.shortlistOf ? { shortlistOf: form.shortlistOf } : { options: form.optionsText.split('\n').map((x) => x.trim()).filter(Boolean) }),
      ...(schedule
        ? { championship: form.championship, rounds: form.roundsText, roundCount: form.roundCount == null ? undefined : Number(form.roundCount), perRound: form.perRound === true }
        : { winnerCount: Number(form.winnerCount ?? 1), ...(form.twoStage ? { narrowTo: Number(form.narrowTo) } : {}) }),
    },
  });
}
const places = (slug, custId, allocations) => call(site.ballot.PUT, { method: 'PUT', slug, account: driver(custId), body: { allocations } });
const adminSees = async (slug) => (await call(admin.polls.GET, { account: ADMIN })).body.find((p) => p.slug === slug);
const anyoneSees = async (slug, account = null) => (await call(site.polls.GET, { account })).body.find((p) => p.slug === slug);
const patch = (slug, body) => call(admin.poll.PATCH, { method: 'PATCH', slug, account: ADMIN, body });

// The club's clock is Pacific: 8 PM on 27 December is 04:00 UTC on the 28th.
const at = (iso) => useClock(() => new Date(iso));
const CARS = ['Supercar Gen 3', "'87 Stock Car", 'Lotus 49', 'Lotus 79', 'Skip Barber', 'Legends Coupe', 'Late Model Stock', 'Street Stock'];

// ---------------------------------------------------------------------------
// The arithmetic
// ---------------------------------------------------------------------------

test('stake points: whole, in proportion, and adding up exactly', () => {
  // The concept graph's own example: a quarter of the stake is 25 of 100.
  assert.deepEqual([...shareStakePoints([{ custId: 1, weight: 25 }, { custId: 2, weight: 75 }], 100)], [[1, 25], [2, 75]]);
  // Three equal shares of 100: 33 each and one left over, which goes to the lowest customer id.
  assert.deepEqual([...shareStakePoints([{ custId: 9, weight: 1 }, { custId: 3, weight: 1 }, { custId: 5, weight: 1 }], 100)], [[9, 33], [3, 34], [5, 33]]);
  // The left-over points go to the largest remainders: 45.5, 30.3, 24.2 of 100.
  const shares = shareStakePoints([{ custId: 1, weight: 45.5 }, { custId: 2, weight: 30.3 }, { custId: 3, weight: 24.2 }], 100);
  assert.deepEqual([...shares], [[1, 46], [2, 30], [3, 24]]);
  // Nobody with no stake, and nobody whose share rounds to nothing.
  const thin = shareStakePoints([{ custId: 1, weight: 1000 }, { custId: 2, weight: 1 }, { custId: 3, weight: 0 }], 10);
  assert.deepEqual([...thin], [[1, 10]]);
  assert.equal(shareStakePoints([], 100).size, 0);
  assert.equal(shareStakePoints([{ custId: 1, weight: 0 }], 100).size, 0);
  // Any field, any total: the shares add up to the total.
  for (const total of [1, 7, 100, 1000]) {
    for (let n = 1; n <= 40; n += 1) {
      const holders = Array.from({ length: n }, (_, i) => ({ custId: i + 1, weight: ((i * 7919) % 97) + 0.37 * i + 1 }));
      const out = shareStakePoints(holders, total);
      assert.equal([...out.values()].reduce((a, b) => a + b, 0), total, `${n} holders share ${total}`);
      assert.ok([...out.values()].every((v) => Number.isInteger(v) && v > 0));
    }
  }
});

test('a poll is scheduled before its window, open inside it, and closed from its closing moment', () => {
  const p = { opensAt: '2026-12-21T20:00:00.000Z', closesAt: '2026-12-28T04:00:00.000Z' };
  assert.equal(pollStatus(p, '2026-12-21T19:59:59.999Z'), 'scheduled');
  assert.equal(pollStatus(p, '2026-12-21T20:00:00.000Z'), 'open');
  assert.equal(pollStatus(p, '2026-12-28T03:59:59.999Z'), 'open');
  assert.equal(pollStatus(p, '2026-12-28T04:00:00.000Z'), 'closed');
  assert.equal(pollStatus(p, '2027-06-01T00:00:00.000Z'), 'closed');
  // A poll with no window has not been started, whatever the time.
  assert.equal(pollStatus({ opensAt: null, closesAt: null }, '2027-06-01T00:00:00.000Z'), 'not-started');
});

test('the rounds a schedule poll decides are read from what the admin typed', () => {
  assert.deepEqual(roundsOf('1, 7'), [1, 7]);
  assert.deepEqual(roundsOf('2-6'), [2, 3, 4, 5, 6]);
  assert.deepEqual(roundsOf('7 1 1'), [1, 7]);
  assert.deepEqual(roundsOf([3, 2]), [2, 3]);
  assert.deepEqual(roundsOf(''), []);
  for (const bad of ['one', '0', '6-2', '1.5', '-3']) assert.throws(() => roundsOf(bad), /not a/);
});

test('a ballot places whole stake points on the poll\'s own options, and no more than the driver holds', () => {
  const options = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
  assert.deepEqual(cleanAllocations({ a: 15, b: 10 }, { options, points: 25 }), { a: 15, b: 10 });
  // Zeros and blanks are left out, and a driver need not place everything.
  assert.deepEqual(cleanAllocations({ a: '4', b: 0, c: '' }, { options, points: 25 }), { a: 4 });
  assert.deepEqual(cleanAllocations({}, { options, points: 25 }), {});
  assert.throws(() => cleanAllocations({ a: 20, b: 6 }, { options, points: 25 }), /places 26 stake points, and you hold 25/);
  assert.throws(() => cleanAllocations({ z: 1 }, { options, points: 25 }), /"z" is not an option of this poll/);
  for (const bad of [-1, 1.5, 'lots', NaN]) assert.throws(() => cleanAllocations({ a: bad }, { options, points: 25 }), /whole numbers, 0 or more/);
  for (const bad of [null, [], 'a']) assert.throws(() => cleanAllocations(bad, { options, points: 25 }), /a ballot lists options/);
});

test('the tally adds up the ballots; ties go to the option more drivers backed, then the one listed first', () => {
  const options = [{ key: 'a', label: 'A', order: 1 }, { key: 'b', label: 'B', order: 2 }, { key: 'c', label: 'C', order: 3 }, { key: 'd', label: 'D', order: 4 }, { key: 'e', label: 'E', order: 5 }];
  const ballots = [{ allocations: { c: 10 } }, { allocations: { b: 6, d: 4 } }, { allocations: { b: 4, d: 6 } }, { allocations: { a: 10, gone: 99 } }];
  const ranked = tally(options, ballots);
  // b and d hold 10 from two drivers each, a and c hold 10 from one: more drivers first, then list order.
  assert.deepEqual(ranked.map((r) => [r.key, r.points, r.supporters]), [['b', 10, 2], ['d', 10, 2], ['a', 10, 1], ['c', 10, 1], ['e', 0, 0]]);
  assert.deepEqual(winnersOf(ranked, 3).map((r) => r.key), ['b', 'd', 'a']);
  // An option nobody put points on never wins, so a poll can select fewer than its winner count.
  assert.deepEqual(winnersOf(ranked, 5).map((r) => r.key), ['b', 'd', 'a', 'c']);
  assert.deepEqual(winnersOf(tally(options, []), 2), []);
});

test('the no-repeat rule: a track fills one round, in one layout, where it holds more points', () => {
  const row = (key, points, supporters = 1, order = 1) => ({ key, label: key.toUpperCase(), points, supporters, order });
  // The same track tops both polls: it goes to the round where it holds more, and the other takes its next.
  let out = placeTogether([
    { slug: 'r1', rounds: [1], ranked: [row('x', 31), row('y', 16)] },
    { slug: 'r7', rounds: [7], ranked: [row('x', 37), row('z', 20)] },
  ]);
  assert.deepEqual(out.get('r7').placed.map((p) => [p.round, p.key]), [[7, 'x']]);
  assert.deepEqual(out.get('r1').placed.map((p) => [p.round, p.key]), [[1, 'y']]);
  assert.deepEqual(out.get('r1').passed.map((p) => [p.key, p.round, p.poll]), [['x', 7, 'r7']]);
  // Level on points, the earlier round keeps it.
  out = placeTogether([
    { slug: 'r7', rounds: [7], ranked: [row('x', 30), row('z', 20)] },
    { slug: 'r1', rounds: [1], ranked: [row('x', 30), row('y', 16)] },
  ]);
  assert.deepEqual(out.get('r1').placed.map((p) => p.key), ['x']);
  assert.deepEqual(out.get('r7').placed.map((p) => p.key), ['z']);
  // Different tracks on top: nothing is passed over.
  out = placeTogether([{ slug: 'r1', rounds: [1], ranked: [row('y', 5), row('x', 4)] }, { slug: 'r7', rounds: [7], ranked: [row('x', 9)] }]);
  assert.deepEqual([out.get('r1').placed[0].key, out.get('r7').placed[0].key, out.get('r1').passed.length], ['y', 'x', 0]);
  // One poll for several rounds elects that many tracks, the most points first, and not their order.
  out = placeTogether([{ slug: 'mid', rounds: [4, 2, 3], ranked: [row('a', 9), row('b', 7), row('c', 5), row('d', 1)] }]);
  assert.deepEqual(out.get('mid').placed.map((p) => [p.round, p.key]), [[null, 'a'], [null, 'b'], [null, 'c']]);
  // Two layouts of one track are the same track: within a poll the one with more points is elected and the next track moves up.
  const lay = (key, track, points) => ({ ...row(key, points), track });
  out = placeTogether([{ slug: 'mid', rounds: [2, 3], ranked: [lay('lime-classic', 'lime', 9), lay('lime-gp', 'lime', 8), lay('z', 'zolder', 5)] }]);
  assert.deepEqual(out.get('mid').placed.map((p) => p.key), ['lime-classic', 'z']);
  assert.deepEqual(out.get('mid').passed.map((p) => [p.key, p.poll, p.as]), [['lime-gp', 'mid', 'LIME-CLASSIC']]);
  // And across polls held together: the round where the track holds more points keeps it, whatever the layout, and the other takes its next.
  out = placeTogether([
    { slug: 'r1', rounds: [1], ranked: [lay('x-full', 'x', 30), lay('y', 'y', 16)] },
    { slug: 'r7', rounds: [7], ranked: [lay('x-short', 'x', 35), lay('z', 'z', 20)] },
  ]);
  assert.deepEqual([out.get('r7').placed[0].key, out.get('r1').placed[0].key], ['x-short', 'y']);
  assert.deepEqual(out.get('r1').passed.map((p) => [p.key, p.round, p.as]), [['x-full', 7, 'X-SHORT']]);
  // Too few tracks with points leaves rounds open, and an option with no points is never placed.
  out = placeTogether([{ slug: 'mid', rounds: [2, 3, 4], ranked: [row('a', 9), row('b', 0)] }]);
  assert.deepEqual([out.get('mid').placed.length, out.get('mid').open], [1, [3, 4]]);
  // A poll that closed earlier keeps its tracks: a later poll passes over them.
  const byRound = placeRounds([
    { slug: 'mid', rounds: [2, 3], closesAt: '2027-01-10T00:00:00Z', ranked: [row('x', 50), row('q', 9), row('y', 8), row('r', 7)] },
    { slug: 'r1', rounds: [1], closesAt: '2027-01-03T00:00:00Z', ranked: [row('x', 5)] },
    { slug: 'r7', rounds: [7], closesAt: '2027-01-03T00:00:00Z', ranked: [row('y', 5)] },
  ]);
  assert.deepEqual(byRound.get('mid').placed.map((p) => [p.round, p.key]), [[null, 'q'], [null, 'r']]);
  assert.deepEqual(byRound.get('mid').passed.map((p) => [p.key, p.round]), [['x', 1], ['y', 7]]);
});

// ---------------------------------------------------------------------------
// The club, with its real stake
// ---------------------------------------------------------------------------

test('set up: the Fall 2026 championship, Long Beach, and a Winter championship of six rounds', async () => {
  useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot(); forgetPolls();
  at('2026-12-21T20:00:00.000Z');
  await setUpClub();
  for (let r = 1; r <= 6; r += 1) await uploadRound(r);
  await uploadLongBeach();
  await createChampionship({ slug: 'winter-series', name: 'Winter Series', season: 'winter-26-27', pointsFormat: 'fast-four/v2', droppedRounds: 1, rounds: 6 });
  const stake = await computeStake({ seasonSlug: 'fall-2026' });
  assert.equal(stake.drivers.length, 20);
  assert.equal(stake.drivers.filter((d) => d.eligible).length, 16);
  assert.equal(stake.drivers.find((d) => d.custId === PROVISIONAL).eligible, false);
});

// ---------------------------------------------------------------------------
// A car poll that closes at a set time with four winners, then a poll between those four
// ---------------------------------------------------------------------------

test('the admin creates a car poll with eight cars and four winners, closing at a set time', async () => {
  const res = await adminCreates({ kind: 'car-poll', name: 'Winter car poll', optionsText: CARS.join('\n'), winnerCount: 4, closesAt: '2026-12-27T20:00', stakeSeason: 'fall-2026' });
  assert.equal(res.status, 200, res.body.error);
  assert.deepEqual(res.body.polls, ['winter-car-poll']);
  assert.match(res.body.notes[0], /16 drivers share 100 stake points from Fall 2026's stake/);

  const p = await adminSees('winter-car-poll');
  assert.equal(p.kind, 'car-poll');
  assert.equal(p.status, 'open');                       // no opening time given: it opens now
  assert.equal(p.opensAt, '2026-12-21T20:00:00.000Z');
  assert.equal(p.closesAt, '2026-12-28T04:00:00.000Z'); // 8 PM Pacific on the 27th
  assert.equal(p.winnerCount, 4);
  assert.deepEqual(p.options.map((o) => o.label), CARS);
  assert.deepEqual(p.options.map((o) => o.key), ['supercar-gen-3', '87-stock-car', 'lotus-49', 'lotus-79', 'skip-barber', 'legends-coupe', 'late-model-stock', 'street-stock']);
  // Every driver's stake points, fixed from the season's stake: they add up to 100.
  assert.deepEqual(new Map(p.admin.drivers.map((d) => [d.custId, d.points])), HOLDINGS);
  assert.equal(p.held, 100);
  assert.equal(p.holders, 16);
});

test('what cannot be carried out is refused, with the reason', async () => {
  const base = { kind: 'car-poll', name: 'Another poll', optionsText: 'A\nB', closesAt: '2026-12-27T20:00' };
  const refused = async (change, pattern) => {
    const res = await adminCreates({ ...base, ...change });
    assert.equal(res.status, 400);
    assert.match(res.body.error, pattern);
  };
  await refused({ name: '   ' }, /name the poll/);
  await refused({ kind: 'vote' }, /what kind of poll/);
  await refused({ optionsText: 'Only one' }, /at least two options/);
  await refused({ optionsText: 'Lotus 49\nlotus  49' }, /listed twice/);
  await refused({ closesAt: '' }, /say when the poll closes/);
  await refused({ closesAt: '2026-12-20T20:00' }, /closes after it opens/);
  await refused({ opensAt: '2026-12-28T20:00' }, /closes after it opens/);
  await refused({ winnerCount: 0 }, /winner count must be a whole number, 1 or more/);
  await refused({ stakeTotal: 0 }, /stake points to share must be a whole number/);
  await refused({ stakeSeason: 'summer-1999' }, /season not found/);
  await refused({ name: 'Winter car poll' }, /a poll with the slug winter-car-poll already exists/);
  await refused({ shortlistOf: 'no-such-poll' }, /was not found/);
  // Nothing was made along the way.
  assert.equal((await call(admin.polls.GET, { account: ADMIN })).body.length, 1);
});

test('drivers place their stake points, and only theirs', async () => {
  const slug = 'winter-car-poll';
  // Nobody signed in, an account with no driver, a driver whose stake is provisional.
  assert.deepEqual(await call(site.ballot.PUT, { method: 'PUT', slug, body: { allocations: {} } }), { status: 401, body: { error: 'sign in to place your stake points' } });
  assert.equal((await call(site.ballot.PUT, { method: 'PUT', slug, account: ADMIN, body: { allocations: {} } })).status, 403);
  const provisional = await places(slug, PROVISIONAL, { 'lotus-49': 1 });
  assert.deepEqual([provisional.status, provisional.body.error], [400, 'you hold no stake points in this poll']);
  // More than they hold, something that is not an option, a fraction, no such poll.
  assert.match((await places(slug, NB, { 'supercar-gen-3': 11, '87-stock-car': 11 })).body.error, /places 22 stake points, and you hold 20/);
  assert.match((await places(slug, NB, { 'porsche-917': 5 })).body.error, /not an option of this poll/);
  assert.match((await places(slug, NB, { 'lotus-49': 2.5 })).body.error, /whole numbers/);
  assert.equal((await places('no-such-poll', NB, {})).status, 404);
  assert.equal((await adminSees(slug)).ballots, 0);

  // A ballot can be changed until the poll closes: saving again replaces it.
  let saved = await places(slug, NB, { 'lotus-49': 20 });
  assert.deepEqual([saved.status, saved.body.placed, saved.body.points], [200, 20, 20]);
  saved = await places(slug, NB, { 'supercar-gen-3': 10, '87-stock-car': 10, 'lotus-49': 0 });
  assert.deepEqual(saved.body.allocations, { 'supercar-gen-3': 10, '87-stock-car': 10 });
  // A ballot that places nothing is withdrawn.
  await places(slug, CB, { 'street-stock': 3 });
  assert.equal((await adminSees(slug)).ballots, 2);
  assert.equal((await places(slug, CB, { 'street-stock': 0 })).body.placed, 0);
  assert.equal((await adminSees(slug)).ballots, 1);

  for (const [custId, allocations] of [
    [CT, { 'lotus-49': 15 }], [PN, { '87-stock-car': 10 }], [CC, { '87-stock-car': 5, 'lotus-79': 5 }],
    [AB, { 'supercar-gen-3': 5, 'lotus-79': 2 }], [AW, { 'lotus-79': 6 }], [TK, { 'legends-coupe': 6 }], [BD, { 'skip-barber': 4 }],
    [MO, { '87-stock-car': 4 }], [ST, { 'late-model-stock': 3 }], [SB, { 'legends-coupe': 3 }], [SAGE, { 'legends-coupe': 3 }], [DM, { 'legends-coupe': 1 }],
    [WR, { 'street-stock': 2 }], [RK, { 'street-stock': 2 }],
  ]) assert.equal((await places(slug, custId, allocations)).status, 200);
});

test('while a poll is open everyone sees the tally as it stands; the result waits for the close, ballots are the admin\'s alone, and a driver sees their own', async () => {
  const slug = 'winter-car-poll';
  const visitor = await anyoneSees(slug);
  assert.equal(visitor.status, 'open');
  // The tally, live: which options lead, with the points on each and how many drivers put them there.
  assert.deepEqual(visitor.standing.map((r) => [r.key, r.points, r.supporters]), [
    ['87-stock-car', 29, 4], ['supercar-gen-3', 15, 2], ['lotus-49', 15, 1], ['legends-coupe', 13, 4], ['lotus-79', 13, 3],
    ['street-stock', 4, 2], ['skip-barber', 4, 1], ['late-model-stock', 3, 1],
  ]);
  // No winners are named until it closes, and nobody's ballot is shown.
  assert.equal(visitor.result, null);
  assert.equal(visitor.admin, null);
  assert.equal(visitor.mine, null);
  assert.deepEqual([visitor.ballots, visitor.placed, visitor.held], [15, 96, 100]);
  const mine = (await anyoneSees(slug, driver(CC))).mine;
  assert.deepEqual([mine.points, mine.placed, mine.allocations], [10, 10, { '87-stock-car': 5, 'lotus-79': 5 }]);
  assert.deepEqual((await anyoneSees(slug, driver(CB))).mine.allocations, {});
  assert.equal((await anyoneSees(slug, driver(CC))).result, null);
  // The admin sees the tally as it stands, and each driver's ballot.
  const p = await adminSees(slug);
  assert.deepEqual(p.admin.tally.map((r) => [r.key, r.points, r.supporters]), [
    ['87-stock-car', 29, 4], ['supercar-gen-3', 15, 2], ['lotus-49', 15, 1], ['legends-coupe', 13, 4], ['lotus-79', 13, 3],
    ['street-stock', 4, 2], ['skip-barber', 4, 1], ['late-model-stock', 3, 1],
  ]);
  assert.deepEqual(p.admin.drivers.find((d) => d.custId === NB).allocations, { 'supercar-gen-3': 10, '87-stock-car': 10 });
  assert.equal(p.admin.drivers.find((d) => d.custId === CB).allocations, null);
});

test('the admin creates the next poll: only the four winners are voted on, and one is selected', async () => {
  // It cannot open before the first poll closes, because its options are not known until then.
  const early = await adminCreates({ kind: 'car-poll', name: 'Winter car final', shortlistOf: 'winter-car-poll', winnerCount: 1, opensAt: '2026-12-27T19:00', closesAt: '2027-01-03T20:00' });
  assert.match(early.body.error, /takes its options from Winter car poll, so it cannot open before that poll closes/);
  // A shortlist of cars cannot be the options of a track poll.
  const wrong = await adminCreates({ kind: 'track-poll', name: 'Mixed up', shortlistOf: 'winter-car-poll', opensAt: '2026-12-27T20:00', closesAt: '2027-01-03T20:00' });
  assert.match(wrong.body.error, /chooses cars, so its shortlist cannot be the options of a poll that chooses tracks/);

  const res = await adminCreates({ kind: 'car-poll', name: 'Winter car final', shortlistOf: 'winter-car-poll', winnerCount: 1, opensAt: '2026-12-27T20:00', closesAt: '2027-01-03T20:00', stakeSeason: 'fall-2026' });
  assert.equal(res.status, 200, res.body.error);
  const p = await adminSees('winter-car-final');
  assert.equal(p.status, 'scheduled');
  // A poll that has not opened has no tally to show.
  assert.equal(p.standing, null);
  assert.deepEqual(p.shortlistOf, { slug: 'winter-car-poll', name: 'Winter car poll', closed: false });
  assert.deepEqual(p.options, []);
  assert.match((await places('winter-car-final', NB, {})).body.error, /has not opened yet/);
  assert.deepEqual((await adminSees('winter-car-poll')).feeds, { slug: 'winter-car-final', name: 'Winter car final' });
});

test('the car poll closes at its time, and its four winners stand', async () => {
  const slug = 'winter-car-poll';
  // One second before 8 PM it is still open; at 8 PM it has closed.
  at('2026-12-28T03:59:59.000Z');
  assert.equal((await anyoneSees(slug)).status, 'open');
  assert.equal((await places(slug, CB, { 'lotus-79': 1 })).status, 200);
  assert.equal((await places(slug, CB, {})).status, 200);
  at('2026-12-28T04:00:00.000Z');
  const p = await anyoneSees(slug);
  assert.equal(p.status, 'closed');
  assert.deepEqual([(await places(slug, CB, { 'lotus-79': 3 })).body.error], ['this poll has closed']);
  // Now everyone sees the tally. Supercar Gen 3 and Lotus 49 are level on 15: two drivers backed the
  // Supercar and one the Lotus. Legends Coupe and Lotus 79 are level on 13 for the last place: four
  // drivers backed the Legends and three the Lotus 79, so the Legends takes it.
  assert.deepEqual(p.result.tally.map((r) => [r.label, r.points]), [
    ["'87 Stock Car", 29], ['Supercar Gen 3', 15], ['Lotus 49', 15], ['Legends Coupe', 13], ['Lotus 79', 13], ['Street Stock', 4], ['Skip Barber', 4], ['Late Model Stock', 3],
  ]);
  assert.deepEqual(p.result.winners.map((w) => w.label), ["'87 Stock Car", 'Supercar Gen 3', 'Lotus 49', 'Legends Coupe']);
  // The tally shown while it was open is the one the result is read from.
  assert.deepEqual(p.standing, p.result.tally);
  assert.equal(p.admin, null);
});

test('the final is between those four only, starts from zero, and selects one', async () => {
  const slug = 'winter-car-final';
  let p = await anyoneSees(slug, driver(NB));
  assert.equal(p.status, 'open');
  assert.deepEqual(p.options.map((o) => o.label), ["'87 Stock Car", 'Supercar Gen 3', 'Lotus 49', 'Legends Coupe']);
  // Nothing carries over: no ballots, and every driver holds their full stake points again.
  assert.deepEqual([p.ballots, p.placed, p.mine.points, p.mine.placed], [0, 0, 20, 0]);
  // A car that did not make the four cannot be voted on.
  assert.match((await places(slug, AW, { 'lotus-79': 6 })).body.error, /"lotus-79" is not an option of this poll/);
  for (const [custId, allocations] of [
    [NB, { 'supercar-gen-3': 20 }], [CT, { 'lotus-49': 15 }], [PN, { '87-stock-car': 10 }], [CC, { '87-stock-car': 10 }], [AB, { 'supercar-gen-3': 7 }],
    [AW, { '87-stock-car': 6 }], [TK, { 'legends-coupe': 6 }], [BD, { '87-stock-car': 4 }], [MO, { 'supercar-gen-3': 4 }], [ST, { '87-stock-car': 4 }],
  ]) assert.equal((await places(slug, custId, allocations)).status, 200);
  assert.equal((await anyoneSees(slug)).result, null);

  at('2027-01-04T04:00:00.000Z');
  p = await anyoneSees(slug);
  assert.equal(p.status, 'closed');
  assert.deepEqual(p.result.tally.map((r) => [r.label, r.points]), [["'87 Stock Car", 34], ['Supercar Gen 3', 31], ['Lotus 49', 15], ['Legends Coupe', 6]]);
  assert.deepEqual(p.result.winners.map((w) => w.label), ["'87 Stock Car"]);
  // The first poll's result is as it was.
  assert.deepEqual((await anyoneSees('winter-car-poll')).result.winners.length, 4);
});

// ---------------------------------------------------------------------------
// Schedule polls: rounds 1 and 7 of seven at the same time, then the middle five in one poll
// ---------------------------------------------------------------------------

const ENDS = ['Lime Rock - Classic', 'Sebring - Club', 'Road America', 'Knockhill - Reverse', 'Belle Isle'];

test('the admin opens voting on rounds 1 and 7 of a seven round championship: two polls, side by side', async () => {
  at('2027-01-05T20:00:00.000Z');
  const form = { kind: 'schedule-poll', name: 'Winter schedule', optionsText: ENDS.join('\n'), championship: 'winter-series', roundCount: 7, closesAt: '2027-01-10T20:00', stakeSeason: 'fall-2026' };
  const refused = async (change, pattern) => assert.match((await adminCreates({ ...form, ...change })).body.error, pattern);
  await refused({ roundsText: '' }, /say which rounds are being voted on/);
  await refused({ roundsText: '1, 8' }, /round 8 is beyond a championship of 7 rounds/);
  await refused({ roundsText: 'first and last' }, /is not a round number/);
  await refused({ roundsText: '1, 7', championship: 'no-such' }, /choose the championship/);

  await refused({ roundsText: '1, 7', perRound: true, note: 'x'.repeat(281) }, /a poll's note can be at most 280 characters/);
  const res = await adminCreates({ ...form, roundsText: '1, 7', perRound: true, note: '  Voted on   together. ' });
  assert.equal(res.status, 200, res.body.error);
  assert.deepEqual(res.body.polls, ['winter-schedule-round-1', 'winter-schedule-round-7']);
  // The note given when they are made is on both; each poll's own can then be written, and taken away.
  assert.deepEqual([(await anyoneSees('winter-schedule-round-1')).note, (await anyoneSees('winter-schedule-round-7')).note], ['Voted on together.', 'Voted on together.']);
  assert.equal((await patch('winter-schedule-round-1', { note: 'The opener: a track the grid knows.' })).status, 200);
  assert.equal((await patch('winter-schedule-round-7', { note: '' })).status, 200);
  assert.match((await patch('winter-schedule-round-7', { note: 'y'.repeat(300) })).body.error, /at most 280 characters/);
  const [r1, r7] = [await anyoneSees('winter-schedule-round-1'), await anyoneSees('winter-schedule-round-7')];
  assert.deepEqual([r1.note, r7.note], ['The opener: a track the grid knows.', null]);
  // A poll made with no note has none.
  assert.equal((await anyoneSees('winter-car-poll')).note, null);
  assert.deepEqual([r1.name, r1.rounds, r1.roundCount, r1.winnerCount, r1.status], ['Winter schedule, round 1', [1], 7, 1, 'open']);
  assert.deepEqual([r7.name, r7.rounds, r7.roundCount, r7.championship], ['Winter schedule, round 7', [7], 7, { slug: 'winter-series', name: 'Winter Series' }]);
  // Same championship, same window: the polls page shows them side by side.
  assert.ok(r1.group);
  assert.equal(r1.group, r7.group);
  assert.equal(r1.closesAt, r7.closesAt);
  assert.equal(r1.closesAt, '2027-01-11T04:00:00.000Z');
  // Each is a poll of its own: a driver holds their full stake points in both.
  assert.deepEqual([(await anyoneSees(r1.slug, driver(NB))).mine.points, (await anyoneSees(r7.slug, driver(NB))).mine.points], [20, 20]);
  // A round is decided by one poll.
  await refused({ name: 'Round 7 again', roundsText: '6-7' }, /round 7 of Winter Series is already decided by the poll Winter schedule, round 7/);
  // The championship still specifies six rounds: nothing changes until winners are put on the schedule.
  assert.equal((await snapshot()).championships.find((c) => c.slug === 'winter-series').roundsSpecified, 6);
});

test('the opening and closing rounds cannot be the same track', async () => {
  // Road America tops both polls: 30 points for round 1, 35 for round 7.
  for (const [custId, allocations] of [[NB, { 'road-america': 20 }], [CT, { 'sebring-club': 15 }], [PN, { 'road-america': 10 }]]) {
    assert.equal((await places('winter-schedule-round-1', custId, allocations)).status, 200);
  }
  for (const [custId, allocations] of [[NB, { 'road-america': 20 }], [CT, { 'road-america': 15 }], [PN, { 'knockhill-reverse': 10 }], [CC, { 'knockhill-reverse': 10 }], [AB, { 'sebring-club': 7 }]]) {
    assert.equal((await places('winter-schedule-round-7', custId, allocations)).status, 200);
  }
  // A poll that has not closed has no winners to put on the schedule.
  assert.match((await call(admin.schedule.POST, { method: 'POST', slug: 'winter-schedule-round-1', account: ADMIN })).body.error, /has not closed, so it has no winners yet/);

  // The admin closes round 1 early with "Close now". Round 7 shares its window, so it closes at the
  // same moment: the two rounds are still decided together, not in the order they were closed.
  at('2027-01-09T20:00:00.000Z');
  const early = await patch('winter-schedule-round-1', { closeNow: true });
  assert.equal(early.status, 200, early.body.error);
  assert.deepEqual(early.body.closed, ['winter-schedule-round-1', 'winter-schedule-round-7']);
  assert.match(early.body.notes[0], /Winter schedule, round 7 shared its window and closed at the same moment/);
  assert.match((await patch('winter-schedule-round-7', { closeNow: true })).body.error, /has already closed/);
  at('2027-01-11T04:00:00.000Z');
  const [r1, r7] = [await anyoneSees('winter-schedule-round-1'), await anyoneSees('winter-schedule-round-7')];
  assert.deepEqual(r1.result.tally.slice(0, 2).map((r) => [r.label, r.points]), [['Road America', 30], ['Sebring - Club', 15]]);
  assert.deepEqual(r7.result.tally.slice(0, 3).map((r) => [r.label, r.points]), [['Road America', 35], ['Knockhill - Reverse', 20], ['Sebring - Club', 7]]);
  // It closes the championship, where it holds more, and round 1 takes its next track.
  assert.deepEqual(r7.result.winners.map((w) => [w.round, w.label]), [[7, 'Road America']]);
  assert.deepEqual(r1.result.winners.map((w) => [w.round, w.label]), [[1, 'Sebring - Club']]);
  assert.deepEqual(r1.result.passed.map((x) => [x.label, x.round, x.poll]), [['Road America', 7, 'Winter schedule, round 7']]);
  assert.deepEqual(r7.result.passed, []);
});

test('the middle five rounds are voted on in one poll: the tracks already elected are not offered, and its top five are elected without an order', async () => {
  at('2027-01-12T20:00:00.000Z');
  const tracks = ['Lime Rock - Classic', 'Sebring - Club', 'Road America', 'Knockhill - Reverse', 'Belle Isle', 'Homestead Miami - Road Course B', 'Long Beach', 'Oulton Park - Fosters', 'Summit Point'];
  const res = await adminCreates({ kind: 'schedule-poll', name: 'Winter schedule, middle rounds', optionsText: tracks.join('\n'), championship: 'winter-series', roundCount: 7, roundsText: '2-6', closesAt: '2027-01-17T20:00', stakeSeason: 'fall-2026' });
  assert.equal(res.status, 200, res.body.error);
  assert.deepEqual(res.body.polls, ['winter-schedule-middle-rounds']);
  const slug = res.body.polls[0];
  let p = await anyoneSees(slug);
  assert.deepEqual([p.rounds, p.winnerCount, p.roundCount, p.status], [[2, 3, 4, 5, 6], 5, 7, 'open']);
  // Sebring opens the championship and Road America closes it, so neither is an option here.
  assert.deepEqual(p.options.map((o) => o.label), ['Lime Rock - Classic', 'Knockhill - Reverse', 'Belle Isle', 'Homestead Miami - Road Course B', 'Long Beach', 'Oulton Park - Fosters', 'Summit Point']);
  assert.deepEqual(p.removed.map((x) => [x.label, x.round, x.poll]), [['Sebring - Club', 1, 'Winter schedule, round 1'], ['Road America', 7, 'Winter schedule, round 7']]);
  // Points sent for a removed track are let go, not refused: the rest of the ballot is saved.
  assert.deepEqual((await places(slug, NB, { 'road-america': 11, 'knockhill-reverse': 9 })).body.allocations, { 'knockhill-reverse': 9 });

  for (const [custId, allocations] of [
    [CT, { 'belle-isle': 15 }], [PN, { 'long-beach': 9 }], [CC, { 'lime-rock-classic': 5, 'oulton-park-fosters': 4 }],
    [AB, { 'homestead-miami-road-course-b': 7 }], [AW, { 'summit-point': 6 }], [TK, { 'sebring-club': 5 }],
  ]) assert.equal((await places(slug, custId, allocations)).status, 200);

  at('2027-01-18T04:00:00.000Z');
  p = await anyoneSees(slug);
  assert.deepEqual(p.result.tally.map((r) => [r.label, r.points]), [
    ['Belle Isle', 15], ['Knockhill - Reverse', 9], ['Long Beach', 9], ['Homestead Miami - Road Course B', 7],
    ['Summit Point', 6], ['Lime Rock - Classic', 5], ['Oulton Park - Fosters', 4],
  ]);
  // The five tracks with the most points are elected. The poll does not say which round each takes.
  assert.deepEqual(p.result.winners.map((w) => [w.round, w.label]), [
    [null, 'Belle Isle'], [null, 'Knockhill - Reverse'], [null, 'Long Beach'], [null, 'Homestead Miami - Road Course B'], [null, 'Summit Point'],
  ]);
  assert.deepEqual(p.result.passed, []);
  assert.deepEqual(p.result.open, []);
  // Six drivers' ballots count: the one whose only points were on Sebring has none.
  assert.equal(p.ballots, 6);
});

test('the admin puts the winners on the schedule, and the championship now specifies seven rounds', async () => {
  const put = (slug, rounds) => call(admin.schedule.POST, { method: 'POST', slug, account: ADMIN, body: rounds ? { rounds } : undefined });
  const first = await put('winter-schedule-round-7');
  assert.equal(first.status, 200, first.body.error);
  assert.deepEqual(first.body.placed, [{ round: 7, track: 'Road America' }]);
  assert.match(first.body.notes.join(' '), /Winter Series now specifies 7 rounds/);
  assert.deepEqual((await put('winter-schedule-round-1')).body.placed, [{ round: 1, track: 'Sebring - Club' }]);
  // The middle rounds were elected without an order: the admin says which round each takes.
  assert.match((await put('winter-schedule-middle-rounds')).body.error, /say which round each of the 5 elected tracks takes/);
  assert.match((await put('winter-schedule-middle-rounds', { 2: 'belle-isle', 3: 'belle-isle', 4: 'long-beach', 5: 'summit-point', 6: 'knockhill-reverse' })).body.error, /Belle Isle is given two rounds/);
  assert.match((await put('winter-schedule-middle-rounds', { 2: 'belle-isle', 3: 'lime-rock-classic', 4: 'long-beach', 5: 'summit-point', 6: 'knockhill-reverse' })).body.error, /was not elected by this poll/);
  const middle = await put('winter-schedule-middle-rounds', { 2: 'belle-isle', 3: 'knockhill-reverse', 4: 'long-beach', 5: 'homestead-miami-road-course-b', 6: 'summit-point' });
  assert.equal(middle.status, 200, middle.body.error);
  assert.equal(middle.body.placed.length, 5);
  // Only a schedule poll decides rounds.
  assert.match((await put('winter-car-final')).body.error, /only a schedule poll decides rounds/);

  forgetSnapshot();
  const c = (await snapshot()).championships.find((x) => x.slug === 'winter-series');
  assert.deepEqual(c.schedule.map((r) => [r.round, r.track]), [
    [1, 'Sebring - Club'], [2, 'Belle Isle'], [3, 'Knockhill - Reverse'], [4, 'Long Beach'], [5, 'Homestead Miami - Road Course B'], [6, 'Summit Point'], [7, 'Road America'],
  ]);
  assert.deepEqual([c.roundsSpecified, c.roundsUploaded, c.status], [7, 0, 'active']);
  // Doing it again changes nothing.
  const before = await graph().version();
  await put('winter-schedule-round-1');
  assert.equal(await graph().version(), before);
});

// ---------------------------------------------------------------------------
// What else the admin can do
// ---------------------------------------------------------------------------

test('the admin can close a poll early, change it, and take its stake points again', async () => {
  at('2027-02-01T20:00:00.000Z');
  const made = await adminCreates({ kind: 'track-poll', name: 'Bonus round', optionsText: 'Daytona\nTalladega\nBristol', winnerCount: 1, closesAt: '2027-02-08T20:00', stakeSeason: 'winter-26-27' });
  assert.equal(made.status, 200, made.body.error);
  const slug = 'bonus-round';
  // Its stake points come from Winter 26/27, where one single session has been run.
  let p = await adminSees(slug);
  assert.equal(p.stakeSeason.name, 'Winter 26/27');
  assert.equal(p.held, 100);
  const holders = new Map(p.admin.drivers.map((d) => [d.custId, d.points]));
  assert.deepEqual([holders.get(1142650), holders.get(59986), holders.get(CC)], [12, 25, 32]);

  assert.equal((await places(slug, 1142650, { daytona: 8, bristol: 4 })).status, 200);
  assert.equal((await places(slug, CC, { talladega: 24 })).status, 200);
  // Removing an option gives the points on it back to their drivers.
  const changed = await patch(slug, { options: ['Daytona', 'Talladega', 'Martinsville'] });
  assert.equal(changed.status, 200, changed.body.error);
  assert.match(changed.body.notes.join(' '), /1 ballot had points on an option that is gone/);
  p = await adminSees(slug);
  assert.deepEqual(p.options.map((o) => o.label), ['Daytona', 'Talladega', 'Martinsville']);
  assert.deepEqual(p.admin.drivers.find((d) => d.custId === 1142650).allocations, { daytona: 8 });

  // Taking the stake points again: nothing has changed in the season, so nobody's holding moves.
  const again = await call(admin.stakePoints.POST, { method: 'POST', slug, account: ADMIN });
  assert.equal(again.status, 200, again.body.error);
  assert.deepEqual(again.body.removed, []);

  // Renaming and moving the window; a window that closes before it opens is refused.
  assert.match((await patch(slug, { closesAt: '2027-01-01T20:00' })).body.error, /closes after it opens/);
  assert.equal((await patch(slug, { name: 'Bonus round track' })).status, 200);
  // Closing it now, an hour in: the result stands from this moment.
  at('2027-02-01T21:00:00.000Z');
  const closed = await patch(slug, { closeNow: true });
  assert.equal(closed.body.closesAt, '2027-02-01T21:00:00.000Z');
  p = await anyoneSees(slug);
  assert.deepEqual([p.name, p.status, p.result.winners.map((w) => w.label)], ['Bonus round track', 'closed', ['Talladega']]);
  assert.match((await call(admin.stakePoints.POST, { method: 'POST', slug, account: ADMIN })).body.error, /has closed and its result stands/);
});

test('taking stake points again removes a ballot that places more than its driver now holds', async () => {
  at('2027-02-02T20:00:00.000Z');
  // A poll sharing 1,000 points, then cut back to 100 by making it again is not possible: instead the
  // season's stake moves. Long Beach is left out of stake, so Winter 26/27 has no stake at all.
  const made = await createPoll({ kind: 'car-poll', name: 'Stake moves', options: ['A', 'B'], closesAt: '2027-02-09T04:00:00.000Z', stakeSeason: 'winter-26-27' });
  assert.deepEqual(made.polls, ['stake-moves']);
  assert.equal((await places('stake-moves', CC, { a: 24 })).status, 200);
  await uploadLongBeach({ stakeExcluded: true });
  const again = await call(admin.stakePoints.POST, { method: 'POST', slug: 'stake-moves', account: ADMIN });
  assert.equal(again.status, 200, again.body.error);
  assert.deepEqual([again.body.holders, again.body.removed], [0, ['Connor Cantrell']]);
  const p = await adminSees('stake-moves');
  assert.deepEqual([p.holders, p.ballots], [0, 0]);
  assert.match((await places('stake-moves', CC, { a: 1 })).body.error, /you hold no stake points/);
  // A poll made now says so.
  const empty = await adminCreates({ kind: 'car-poll', name: 'Nobody yet', optionsText: 'A\nB', closesAt: '2027-02-09T20:00', stakeSeason: 'winter-26-27' });
  assert.match(empty.body.notes.join(' '), /No driver holds stake in Winter 26\/27 yet/);
  await uploadLongBeach();
});

// ---------------------------------------------------------------------------
// A two-stage car poll: the first stage narrows to three, then it waits for the admin
// ---------------------------------------------------------------------------

test('a two-stage car poll: stage 1 narrows to three, and the final waits for the admin to start it', async () => {
  at('2027-03-01T20:00:00.000Z');
  // The first stage narrows, so it selects fewer than it was given, and at least two.
  assert.match((await adminCreates({ kind: 'car-poll', name: 'Spring car poll', optionsText: 'A\nB\nC', twoStage: true, narrowTo: 3, closesAt: '2027-03-07T20:00' })).body.error, /narrows 3 options to fewer/);
  assert.match((await adminCreates({ kind: 'car-poll', name: 'Spring car poll', optionsText: CARS.join('\n'), twoStage: true, narrowTo: 1, closesAt: '2027-03-07T20:00' })).body.error, /two or more/);
  await assert.rejects(createPoll({ kind: 'schedule-poll', name: 'Staged schedule', options: ['A', 'B'], championship: 'winter-series', rounds: '1', closesAt: '2027-03-07T20:00', narrowTo: 2 }), /a schedule poll is not held in stages/);

  const res = await adminCreates({ kind: 'car-poll', name: 'Spring car poll', optionsText: CARS.join('\n'), twoStage: true, narrowTo: 3, winnerCount: 1, closesAt: '2027-03-07T20:00', stakeSeason: 'fall-2026' });
  assert.equal(res.status, 200, res.body.error);
  assert.deepEqual(res.body.polls, ['spring-car-poll-stage-1', 'spring-car-poll-final']);
  assert.match(res.body.notes.join(' '), /The final between the 3 that stage 1 selects is not started/);

  const first = await adminSees('spring-car-poll-stage-1');
  assert.deepEqual([first.name, first.status, first.winnerCount, first.feeds.slug], ['Spring car poll, stage 1', 'open', 3, 'spring-car-poll-final']);
  let final = await adminSees('spring-car-poll-final');
  assert.deepEqual([final.name, final.status, final.winnerCount, final.opensAt, final.closesAt], ['Spring car poll, final', 'not-started', 1, null, null]);
  assert.deepEqual(final.options, []);

  for (const [custId, allocations] of [[NB, { 'supercar-gen-3': 20 }], [CT, { 'lotus-49': 15 }], [PN, { 'lotus-79': 10 }], [CC, { '87-stock-car': 10 }]]) {
    assert.equal((await places('spring-car-poll-stage-1', custId, allocations)).status, 200);
  }
  // The final cannot be voted in, and cannot be started, while stage 1 is still running.
  assert.match((await places('spring-car-poll-final', NB, {})).body.error, /has not been started yet/);
  const tooSoon = await patch('spring-car-poll-final', { startNow: true, closesAt: '2027-03-14T20:00' });
  assert.match(tooSoon.body.error, /cannot open before that poll closes/);
  assert.match((await patch('spring-car-poll-final', { startNow: true })).body.error, /say when the poll closes/);
});

test('stage 1 closes at its time; the final stays not started, with the three it will be between', async () => {
  at('2027-03-08T04:00:00.000Z');
  const first = await anyoneSees('spring-car-poll-stage-1');
  assert.equal(first.status, 'closed');
  // '87 Stock Car and Lotus 79 are level on 10 from one driver each: the one listed first takes third.
  assert.deepEqual(first.result.winners.map((w) => w.label), ['Supercar Gen 3', 'Lotus 49', "'87 Stock Car"]);
  // A week later nobody has started the final, and it is still waiting.
  at('2027-03-15T04:00:00.000Z');
  const final = await anyoneSees('spring-car-poll-final', driver(NB));
  assert.equal(final.status, 'not-started');
  assert.deepEqual(final.options.map((o) => o.label), ['Supercar Gen 3', 'Lotus 49', "'87 Stock Car"]);
  assert.deepEqual(final.shortlistOf, { slug: 'spring-car-poll-stage-1', name: 'Spring car poll, stage 1', closed: true });
  assert.match((await places('spring-car-poll-final', NB, { 'lotus-49': 20 })).body.error, /has not been started yet/);
});

test('the admin starts the final: the points are back to zero, and one of the three is selected', async () => {
  const slug = 'spring-car-poll-final';
  at('2027-03-16T02:30:00.000Z');
  const started = await patch(slug, { startNow: true, closesAt: '2027-03-21T20:00' });
  assert.equal(started.status, 200, started.body.error);
  let p = await adminSees(slug);
  assert.deepEqual([p.status, p.opensAt, p.closesAt], ['open', '2027-03-16T02:30:00.000Z', '2027-03-22T03:00:00.000Z']);
  // From zero: no ballots, nothing on any option, and every driver holds what they held in stage 1.
  assert.deepEqual(p.admin.tally.map((r) => r.points), [0, 0, 0]);
  assert.equal(p.ballots, 0);
  assert.deepEqual(new Map(p.admin.drivers.map((d) => [d.custId, d.points])), HOLDINGS);
  // Stage 1's ballots are still stage 1's.
  assert.equal((await adminSees('spring-car-poll-stage-1')).ballots, 4);

  for (const [custId, allocations] of [[NB, { 'lotus-49': 20 }], [CT, { 'lotus-49': 15 }], [CC, { '87-stock-car': 10 }], [PN, { 'supercar-gen-3': 10 }]]) {
    assert.equal((await places(slug, custId, allocations)).status, 200);
  }
  at('2027-03-22T03:00:00.000Z');
  p = await anyoneSees(slug);
  assert.equal(p.status, 'closed');
  assert.deepEqual(p.result.winners.map((w) => [w.label, w.points]), [['Lotus 49', 35]]);
});

test('deleting a poll removes it and its ballots, but not while another poll takes its shortlist', async () => {
  const del = (slug, confirm = slug) => call(admin.poll.DELETE, { method: 'DELETE', slug, account: ADMIN, search: `?confirm=${confirm}` });
  assert.equal((await del('winter-car-poll', '')).status, 409);
  assert.match((await del('winter-car-poll')).body.error, /Winter car final takes its shortlist from this poll\. Delete that poll first/);
  assert.equal((await del('no-such-poll')).status, 404);
  const before = (await call(admin.polls.GET, { account: ADMIN })).body.length;
  assert.equal((await del('winter-car-final')).status, 200);
  assert.equal((await del('winter-car-poll')).status, 200);
  assert.equal((await call(admin.polls.GET, { account: ADMIN })).body.length, before - 2);
  assert.deepEqual(await graph().getGraph(graphs.poll('winter-car-poll')), []);
  assert.equal(readPolls(await graph().getGraph(graphs.polls)).some((p) => p.slug.startsWith('winter-car')), false);
});

// ---------------------------------------------------------------------------
// In the graph
// ---------------------------------------------------------------------------

test('polls are stored in the graph with terms the ontology declares, and nothing about accounts', async () => {
  const g = graph();
  const polls = await g.getGraph(graphs.polls);
  const paper = await g.getGraph(graphs.poll('winter-schedule-round-7'));
  const declared = new Set([...readFileSync(new URL('../vocab/ontology.ttl', import.meta.url), 'utf8').matchAll(/^arc:(\w+) a owl:/gm)].map((m) => m[1]));
  const used = new Set();
  for (const t of [...polls, ...paper]) {
    if (t.p.startsWith(NS)) used.add(t.p.slice(NS.length));
    if (t.p === RDF_TYPE && t.o.iri?.startsWith(NS)) used.add(t.o.iri.slice(NS.length));
  }
  assert.deepEqual([...used].filter((term) => !declared.has(term)), []);
  for (const term of ['Poll', 'CarPoll', 'TrackPoll', 'SchedulePoll', 'PollOption', 'StakePointsHolding', 'Ballot', 'Allocation', 'shortlistOf', 'decidesRound', 'roundCount', 'stakePoints']) assert.ok(used.has(term), term);
  // A schedule poll is a track poll, and a poll.
  const types = polls.filter((t) => t.s.endsWith('/poll/winter-schedule-round-7') && t.p === RDF_TYPE).map((t) => t.o.iri).sort();
  assert.deepEqual(types, [arc('Poll'), arc('SchedulePoll'), arc('TrackPoll')]);
  // The poll's own graph: sixteen holdings and five ballots, read back as they were saved.
  const { holdings, ballots } = readBallots(paper);
  assert.deepEqual(holdings, HOLDINGS);
  assert.deepEqual([...ballots.keys()].sort((a, b) => a - b), [CC, PN, NB, CT, AB].sort((a, b) => a - b));
  assert.deepEqual(ballots.get(CC).allocations, { 'knockhill-reverse': 10 });
  // No email address or account id anywhere in what the polls wrote.
  assert.equal([...polls, ...paper].some((t) => /@|a-\d+/.test(t.o.value ?? '')), false);
});

// The poll page's arithmetic: the tally as a driver sees it while they place
// points, who would win now, the search, and the time left.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveTally, winningNow, matches, timeLeft, placedOf, sameAllocations, clean } from '../src/lib/poll-board.js';
import { tally } from '../src/lib/server/poll/tally.js';

const OPTIONS = [{ key: 'a', label: 'Alpha' }, { key: 'b', label: 'Bravo' }, { key: 'c', label: 'Charlie', image: '/c.jpg' }, { key: 'd', label: 'Delta' }];
// The server's tally with this driver's saved ballot (a: 3, b: 2) counted in it.
const STANDING = [{ key: 'a', points: 10, supporters: 2 }, { key: 'b', points: 6, supporters: 3 }, { key: 'c', points: 6, supporters: 1 }, { key: 'd', points: 0, supporters: 0 }];
const SAVED = { a: 3, b: 2 };

test('with nothing changed the live tally is the server\'s tally, ranked, each option with the driver\'s own points', () => {
  const rows = liveTally(OPTIONS, STANDING, SAVED);
  assert.deepEqual(rows.map((r) => [r.rank, r.key, r.points, r.supporters, r.mine]), [[1, 'a', 10, 2, 3], [2, 'b', 6, 3, 2], [3, 'c', 6, 1, 0], [4, 'd', 0, 0, 0]]);
  assert.equal(rows[2].image, '/c.jpg');
  assert.equal(rows[0].image, null);
});

test('a click shows at once: the saved ballot is taken out of the tally and what is on the page put in', () => {
  // The driver takes everything off Alpha and Bravo and puts it on Delta.
  const rows = liveTally(OPTIONS, STANDING, SAVED, { d: 5 });
  assert.deepEqual(rows.map((r) => [r.key, r.points, r.supporters, r.mine]), [['a', 7, 1, 0], ['c', 6, 1, 0], ['d', 5, 1, 5], ['b', 4, 2, 0]]);
  // The points on the page add up to what was there before: nothing is counted twice.
  assert.equal(rows.reduce((a, r) => a + r.points, 0), STANDING.reduce((a, r) => a + r.points, 0));
});

test('level on points, the option more drivers back ranks higher, then the one listed first: the server\'s own rule', () => {
  const ballots = [{ allocations: { a: 4 } }, { allocations: { b: 2 } }, { allocations: { b: 2 } }, { allocations: { c: 4 } }, { allocations: { d: 1 } }];
  const options = OPTIONS.map((o, i) => ({ ...o, order: i + 1 }));
  const server = tally(options, ballots);
  const page = liveTally(OPTIONS, server.map((r) => ({ key: r.key, points: r.points, supporters: r.supporters })), {});
  assert.deepEqual(page.map((r) => r.key), server.map((r) => r.key));
  assert.deepEqual(page.map((r) => r.key), ['b', 'a', 'c', 'd']);
});

test('before a poll opens there is no tally: the options stand in the order they are listed, on no points', () => {
  assert.deepEqual(liveTally(OPTIONS, null).map((r) => [r.key, r.points]), [['a', 0], ['b', 0], ['c', 0], ['d', 0]]);
});

test('who would win now: the top of the tally up to the winner count, and never an option with no points', () => {
  const rows = liveTally(OPTIONS, STANDING, SAVED);
  assert.equal(winningNow(rows, 2), 2);
  assert.equal(winningNow(rows, 4), 3);
  assert.equal(winningNow(liveTally(OPTIONS, null), 4), 0);
});

test('a ballot: what it places, and whether two are the same whatever zeros they carry', () => {
  assert.equal(placedOf({ a: 3, b: 0, c: 2 }), 5);
  assert.deepEqual(clean({ a: 3, b: 0 }), { a: 3 });
  assert.ok(sameAllocations({ a: 3, b: 0 }, { a: 3 }));
  assert.ok(sameAllocations({}, null));
  assert.ok(!sameAllocations({ a: 3 }, { a: 2 }));
  assert.ok(!sameAllocations({ a: 3 }, { a: 3, b: 1 }));
});

test('the search finds an option by any words in its name, whatever their case or accents', () => {
  assert.ok(matches('Porsche 911 GT3 Cup (992.1)', 'porsche cup'));
  assert.ok(matches('Autódromo José Carlos Pace - Grand Prix', 'autodromo jose'));
  assert.ok(matches('Lotus 79', '  79 '));
  assert.ok(matches('Lotus 79', ''));
  assert.ok(!matches('Lotus 79', 'lotus 49'));
});

test('the time left reads short: days and hours, then hours and minutes, then minutes and seconds', () => {
  const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;
  assert.equal(timeLeft(6 * D + 4 * H + 59 * M), '6d 4h');
  assert.equal(timeLeft(3 * H + 5 * M), '3h 05m');
  assert.equal(timeLeft(12 * M + 5 * S), '12m 05s');
  assert.equal(timeLeft(45 * S + 900), '45s');
  assert.equal(timeLeft(0), null);
  assert.equal(timeLeft(-5), null);
});

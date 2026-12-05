import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickChampionship, pickStakeSeason, clubRatePoints, cleanestDrivers } from '../src/lib/server/home.js';
import { WINDOW_RACES, MIN_RACES } from '../src/lib/stake-rules.js';

// Three seasons, each with a championship series; which one the homepage
// shows depends on what has raced.
const seasons = [
  { slug: 'spring', name: 'Spring', startsAt: '2026-03-01T00:00:00Z' },
  { slug: 'summer', name: 'Summer', startsAt: '2026-06-01T00:00:00Z' },
  { slug: 'fall', name: 'Fall', startsAt: '2026-09-01T00:00:00Z' },
];
const series = [
  { slug: 'spring-gt', season: 'spring', eventType: 'league-fast-four', status: 'complete' },
  { slug: 'summer-gt', season: 'summer', eventType: 'league-fast-four', status: 'complete' },
  { slug: 'fall-gt', season: 'fall', eventType: 'league-fast-four', status: 'active' },
  { slug: 'fall-cup', season: 'fall', eventType: 'hosted-qual-race', status: 'active' },
];
const inFall = new Date('2026-10-01T00:00:00Z');

test('the current season’s championship, once it has raced', () => {
  const roundsRun = new Map([['summer-gt', 8], ['fall-gt', 1]]);
  assert.equal(pickChampionship({ seasons, series, roundsRun, now: inFall })?.slug, 'fall-gt');
});

test('the season before, while the current one has not raced', () => {
  const roundsRun = new Map([['spring-gt', 8], ['summer-gt', 8]]);
  assert.equal(pickChampionship({ seasons, series, roundsRun, now: inFall })?.slug, 'summer-gt');
});

test('back past a season with no raced championship', () => {
  const roundsRun = new Map([['spring-gt', 8]]);
  assert.equal(pickChampionship({ seasons, series, roundsRun, now: inFall })?.slug, 'spring-gt');
});

test('never a single-session series, and null with nothing raced', () => {
  assert.equal(pickChampionship({ seasons, series, roundsRun: new Map([['fall-cup', 3]]), now: inFall }), null);
  assert.equal(pickChampionship({ seasons, series, roundsRun: new Map(), now: inFall }), null);
});

test('with no season filed, the championship that raced most recently', () => {
  const loose = [
    { slug: 'a', season: null, eventType: 'league-fast-four', status: 'complete' },
    { slug: 'b', season: null, eventType: 'league-fast-four', status: 'complete' },
  ];
  const latest = new Map([['a', '2026-05-01T00:00:00Z'], ['b', '2026-07-01T00:00:00Z']]);
  assert.equal(pickChampionship({ seasons: [], series: loose, roundsRun: new Map([['a', 2], ['b', 2]]), latest })?.slug, 'b');
});

test('stake season: the one running now, else the latest started, else the newest', () => {
  assert.equal(pickStakeSeason(seasons, inFall)?.slug, 'fall');
  const gap = [{ slug: 'spring', startsAt: '2026-03-01T00:00:00Z', endsAt: '2026-04-01T00:00:00Z' }, { slug: 'winter', startsAt: '2027-01-01T00:00:00Z' }];
  assert.equal(pickStakeSeason(gap, new Date('2026-06-01T00:00:00Z'))?.slug, 'spring');
  assert.equal(pickStakeSeason([{ slug: 'winter', startsAt: '2027-01-01T00:00:00Z' }], inFall)?.slug, 'winter');
  assert.equal(pickStakeSeason([], inFall), null);
});

test('clubRatePoints is the club’s pooled rate over its last WINDOW_RACES races after each race, with the race’s own rate alongside', () => {
  const row = (custId, incidents, laps) => ({ custId, displayName: `D${custId}`, finish: 1, incidents, lapsComplete: laps });
  const ev = (id, startTime, corners, rows, kind = 'feature') => ({
    id, kind: 'single', startTime, sub: { title: id, track: { name: id, category: 'Road', corners }, simsessions: [{ kind, results: rows }] },
  });
  const events = [
    ev('b', '2026-02-01T00:00:00Z', 10, [row(1, 2, 10), row(2, 1, 5)]),   // 3 over 150 corners
    ev('a', '2026-01-01T00:00:00Z', 4, [row(1, 0, 10), row(2, 4, 10)]),   // 4 over 80
    ev('c', '2026-03-01T00:00:00Z', null, [row(1, 9, 10)]),               // no corner count
    ev('d', '2026-04-01T00:00:00Z', 4, [row(1, 9, 0)]),                   // no laps
    ev('q', '2026-05-01T00:00:00Z', 4, [row(1, 9, 10)], 'qualifying'),    // not a race
  ];
  const pts = clubRatePoints(events);
  // d (no laps) and q (no race session) make no point; c has no rate of its own but shows the window's.
  assert.deepEqual(pts.map((p) => p.id), ['a', 'b', 'c']);
  assert.deepEqual(pts.map((p) => p.value), [4 / 80, 7 / 230, 7 / 230]);
  assert.deepEqual(pts.map((p) => p.own), [4 / 80, 3 / 150, null]);
  assert.equal(pts[0].title, 'a');
  // The window rolls: with a window of one, each point is the race alone.
  assert.deepEqual(clubRatePoints(events, { window: 1 }).map((p) => p.value), [4 / 80, 3 / 150]);
  // Nothing rated yet: no point.
  assert.deepEqual(clubRatePoints([events[2]]), []);
});

test('cleanestDrivers ranks the club’s last races by incidents per corner, leaving out drivers under the minimum', () => {
  const row = (custId, incidents, laps) => ({ custId, displayName: `D${custId}`, finish: 1, incidents, lapsComplete: laps });
  const ev = (id, day, rows, corners = 1) => ({
    id, kind: 'single', startTime: `2026-01-${String(day).padStart(2, '0')}T00:00:00Z`,
    sub: { title: id, track: { name: id, category: 'Road', corners }, simsessions: [{ kind: 'feature', results: rows }] },
  });
  // Ten rated races; the window keeps the newest WINDOW_RACES. Driver 1 is
  // in all, clean; driver 2 in all, rough; driver 3 in only the oldest two
  // (outside the window); driver 4 in one inside it (provisional).
  const events = Array.from({ length: 10 }, (_, i) => ev(`r${i + 1}`, i + 1, [
    row(1, i < 2 ? 50 : 0, 10), row(2, 2, 10), ...(i < 2 ? [row(3, 0, 10)] : []), ...(i === 9 ? [row(4, 0, 10)] : []),
  ]));
  const { of, top, drivers } = cleanestDrivers(events);
  assert.equal(of, WINDOW_RACES);
  assert.equal(top, 5);
  assert.deepEqual(drivers.map((d) => d.custId), [1, 2]);
  // Before the newest race the window still held one of driver 1's rough
  // races, so they sat second: the newest race moved them up one.
  assert.deepEqual(drivers.map((d) => d.posChange), [1, -1]);
  // A driver only just ranked has no earlier place.
  const joined = [...events, ev('r11', 11, [row(1, 0, 10), row(2, 2, 10), row(6, 0, 10)]), ev('r12', 12, [row(1, 0, 10), row(2, 2, 10), row(6, 0, 10)])];
  assert.equal(cleanestDrivers(joined).drivers.find((d) => d.custId === 6).posChange, null);
  // Every ranked driver is listed, not only the top.
  const field = Array.from({ length: 3 }, (_, i) => ev(`f${i}`, 20 + i, [1, 2, 3, 4, 5, 6, 7].map((id) => row(id, id, 10))));
  assert.equal(cleanestDrivers(field).drivers.length, 7);
  assert.equal(drivers[0].ipc, 0); // the old rough races fell out of the window
  assert.equal(drivers[0].races, WINDOW_RACES);
  assert.equal(drivers[0].level, 1);
  assert.equal(drivers[1].level, 0);
  // Races with no corner count are not in the window at all.
  const unrated = [...events, ev('x', 20, [row(5, 0, 10)], null)];
  assert.equal(cleanestDrivers(unrated).of, WINDOW_RACES);
  // The minimum is what the rule says.
  assert.equal(cleanestDrivers(events.slice(-1)).drivers.length, MIN_RACES > 1 ? 0 : 3);
});

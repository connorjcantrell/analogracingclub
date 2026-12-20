import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickChampionship, pickStakeSeason, clubRatePoints, photosOf, mediaItems, recentVideoItems } from '../src/lib/server/home.js';
import { WINDOW_RACES } from '../src/lib/stake-rules.js';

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

test('the carousel: the newest photos, newest race first, the newest featured photo leading', () => {
  const sub = { featuredImage: 'https://x/b.jpg', images: [{ url: 'https://x/a.jpg' }, { url: 'https://x/b.jpg' }, { url: 'https://x/c.jpg' }] };
  assert.deepEqual(photosOf(sub), ['https://x/b.jpg', 'https://x/a.jpg', 'https://x/c.jpg']);
  assert.deepEqual(photosOf({ images: [{ url: 'https://x/a.jpg' }] }), ['https://x/a.jpg']);
  assert.deepEqual(photosOf({}), []);
  const events = [
    { id: 3, kind: 'single', startTime: '2026-03-01T00:00:00Z', sub: { title: 'Three', images: [{ url: 'https://x/e.jpg' }] } },
    { id: 2, kind: 'single', startTime: '2026-02-01T00:00:00Z', sub: { title: 'Two', ...sub } },
    { id: 1, kind: 'single', startTime: '2026-01-01T00:00:00Z', sub: { title: 'One', featuredImage: 'https://x/d.jpg', images: [{ url: 'https://x/d.jpg' }] } },
    { id: 0, kind: 'single', startTime: '2025-12-01T00:00:00Z', sub: { title: 'None' } },
  ];
  const items = mediaItems({ events });
  // The last race has no featured photo, so the one before's leads; then the newest uploads, race by race.
  assert.deepEqual(items.map((m) => m.image), ['https://x/b.jpg', 'https://x/e.jpg', 'https://x/a.jpg', 'https://x/c.jpg', 'https://x/d.jpg']);
  assert.equal(items[0].href, '/results/2');
  assert.equal(items[0].caption, 'Single Session · Two');
  assert.equal(items[1].href, '/results/3');
  assert.ok(items.every((m) => !('kind' in m) && m.date.endsWith('Z')));
  // Capped.
  assert.deepEqual(mediaItems({ events, photos: 2 }).map((m) => m.image), ['https://x/b.jpg', 'https://x/e.jpg']);
  // Without a featured photo anywhere, strictly newest race first.
  const plain = events.map((e) => ({ ...e, sub: { title: e.sub.title, images: e.sub.images } }));
  assert.deepEqual(mediaItems({ events: plain }).map((m) => m.image), ['https://x/e.jpg', 'https://x/a.jpg', 'https://x/b.jpg', 'https://x/c.jpg', 'https://x/d.jpg']);
  assert.deepEqual(mediaItems({ events: [] }), []);
});

test('the video row: the last uploaded videos, newest first, an undated one left out', () => {
  const videos = [
    { id: 'v1', publishedAt: '2026-01-10T00:00:00Z' },
    { id: 'v3', publishedAt: null },
    { id: 'v2', publishedAt: '2026-02-10T00:00:00Z' },
    { id: 'v4', publishedAt: '2026-03-10T00:00:00Z' },
    { id: 'v5', publishedAt: '2026-04-10T00:00:00Z' },
    { id: 'v6', publishedAt: '2026-05-10T00:00:00Z' },
  ];
  assert.deepEqual(recentVideoItems(videos).map((v) => v.id), ['v6', 'v5', 'v4', 'v2']);
  assert.deepEqual(recentVideoItems(videos, { clips: 2 }).map((v) => v.id), ['v6', 'v5']);
  assert.deepEqual(recentVideoItems([]), []);
});

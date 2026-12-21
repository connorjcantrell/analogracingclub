// The port from the old site (scripts/port): the old database's shapes become
// seasons, championships and events in the graph, with the same points.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useGraph, memoryGraph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { forgetSnapshot, snapshot } from '../src/lib/server/read/index.js';
import { loadPointsFormats, listPointsFormats } from '../src/lib/server/points/index.js';
import { slugify } from '../src/lib/server/club/index.js';
import { computeStandings } from '../src/lib/server/standings/index.js';
import { photoTriples, readPhotos } from '../src/lib/server/photos/index.js';
import { formatFor, seasonHolding, plan, run } from '../scripts/port/import.js';
import { ROUNDS, LONG_BEACH, standingsAsUploadedNow, standingsRow } from './helpers/club.js';

const FAST_FOUR = { qualifying: { base: { 1: 7, 2: 5, 3: 3, 4: 1 } }, sprint: { base: {}, lapLedBonus: 1 }, feature: { base: Object.fromEntries([20, 18, 16, 14, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((p, i) => [i + 1, p])), lapLedBonus: 1 }, practice: { base: {} } };
const SUMMER = { ...FAST_FOUR, sprint: { base: {}, lapLedBonus: 0 }, feature: { ...FAST_FOUR.feature, lapLedBonus: 0 } };
const FIELD = { qualifying: { base: {} }, sprint: { scale: 'field' }, feature: { scale: 'field' }, practice: { base: {} } };
const NOTHING = { qualifying: { base: {} }, sprint: { base: {} }, feature: { base: {} }, practice: { base: {} } };

async function fresh() {
  useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot();
  await loadPointsFormats();
  return listPointsFormats();
}

test('the old formats are matched by name, and a custom table by what it pays', async () => {
  const formats = await fresh();
  assert.equal(formatFor({ format: 'fast-four', pointsConfig: FAST_FOUR }, formats).id, 'fast-four/v1');
  assert.equal(formatFor({ format: 'fast-four-v2' }, formats).id, 'fast-four/v2');
  assert.equal(formatFor({ format: 'field-size', pointsConfig: FIELD }, formats).id, 'incremental/v1');
  assert.equal(formatFor({ format: 'unscored', pointsConfig: NOTHING }, formats).id, 'unscored/v1');
  // Summer 2026: the Fast Four table with no lap-led bonus.
  assert.equal(formatFor({ format: 'custom', pointsConfig: SUMMER }, formats).id, 'fast-four/v0');
  assert.equal(formatFor({ format: 'custom', pointsConfig: FAST_FOUR }, formats).id, 'fast-four/v1');
  assert.equal(formatFor({ format: 'custom', pointsConfig: NOTHING }, formats).id, 'unscored/v1');
  assert.throws(() => formatFor({ format: 'custom', pointsConfig: { ...SUMMER, qualifying: { base: { 1: 9 } } } }, formats), /no points format pays/);
});

test('a championship belongs to the season its first event starts in', () => {
  const seasons = [{ name: 'Winter 26/27', startsAt: '2026-10-24T07:00:00.000Z', endsAt: null }];
  assert.equal(seasonHolding(seasons, '2026-12-04T01:01:05Z', slugify), 'winter-26-27');
  assert.equal(seasonHolding(seasons, '2026-09-18T00:30:23Z', slugify), null);
  const two = [...seasons, { name: 'Spring 27', startsAt: '2027-03-01T08:00:00.000Z', endsAt: null }];
  assert.equal(seasonHolding(two, '2027-01-01T00:00:00Z', slugify), 'winter-26-27');
  assert.equal(seasonHolding(two, '2027-03-02T00:00:00Z', slugify), 'spring-27');
});

test('photos round-trip through the graph in order, with the featured one', () => {
  const images = [{ url: '/assets/rounds/x-1/aaaa.jpg', name: '1.jpg', bytes: 10 }, { url: '/assets/rounds/x-1/bbbb.jpg', name: '2.jpg', bytes: 20 }];
  const back = readPhotos(photoTriples(1, { images, featuredImage: images[1].url }));
  assert.deepEqual(back.get(1), { images, featuredImage: images[1].url });
  // A featured image that is not one of the event's photos is dropped.
  assert.equal(readPhotos(photoTriples(1, { images, featuredImage: '/assets/rounds/x-1/zzzz.jpg' })).get(1).featuredImage, null);
});

test('the port: the old site\'s Fall 2026 and Long Beach come through with the same standings and their photos', async () => {
  await fresh();
  const dir = mkdtempSync(join(tmpdir(), 'arc-port-'));
  mkdirSync(join(dir, 'events'));
  for (const id of [...ROUNDS, LONG_BEACH]) copyFileSync(new URL(`../data/eventresult-${id}.json`, import.meta.url), join(dir, 'events', `${id}.json`));
  const schedule = [['Lime Rock - Classic', '9/17'], ['Sebring - Club', '9/24'], ['Homestead Miami - Road Course B', '10/1'], ['Belle Isle', '10/8'], ['Road America', '10/15'], ['Knockhill - Reverse', '10/22']]
    .map(([track, date], i) => ({ round: i + 1, track, date, multiplier: i === 5 ? 2 : 1 }));
  const images = [{ url: '/assets/rounds/fall-2026-88714493/26ff379ebcb76915.jpg', name: '1.jpg', bytes: 645659 }, { url: '/assets/rounds/fall-2026-88714493/c38f7d6ae6feafea.jpg', name: '7.jpg', bytes: 684017 }];
  const manifest = {
    seasons: [{ name: 'Winter 26/27', startsAt: '2026-10-24T07:00:00.000Z', endsAt: null }],
    series: [{ slug: 'fall-2026', name: 'Fall 2026', eventType: 'league-fast-four', dropCount: 1, schedule, format: 'fast-four', pointsConfig: FAST_FOUR }],
    subsessions: [
      ...ROUNDS.map((id, i) => ({ subsessionId: id, seriesSlug: 'fall-2026', round: i + 1, eventType: 'league-fast-four', stakeExcluded: false, startTime: `2026-${i < 2 ? '09' : '10'}-${String([18, 25, 2, 9, 16, 23][i]).padStart(2, '0')}T00:30:00Z`, ...(i === 0 ? { images, featuredImage: images[1].url } : {}) })),
      { subsessionId: LONG_BEACH, seriesSlug: null, round: null, eventType: 'hosted-qual-race', title: 'Long Beach Street Circuit', format: 'field-size', pointsConfig: FIELD, stakeExcluded: false, startTime: '2026-11-20T01:45:31Z' },
    ],
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));

  const p = await plan(manifest, { formats: await listPointsFormats(), slugify });
  assert.deepEqual(p.championships[0].schedule[5], { track: 'Knockhill - Reverse', date: '10/22', doublePoints: true });
  assert.deepEqual(p.events[6].what, { kind: 'single-session', name: 'Long Beach Street Circuit', pointsFormat: 'incremental/v1', stakeExcluded: false });

  const quiet = () => {};
  const out = await run(dir, { log: quiet });
  assert.deepEqual([out.seasons, out.championships, out.uploaded, out.kept, out.photos], [1, 1, 7, 0, 2]);
  // Run again: nothing is uploaded twice.
  const again = await run(dir, { log: quiet });
  assert.deepEqual([again.uploaded, again.kept], [0, 7]);

  forgetSnapshot();
  const { standings } = await computeStandings({ seriesSlug: 'fall-2026' });
  assert.deepEqual(standings.map(standingsRow), standingsAsUploadedNow());
  const { docs } = await snapshot();
  const first = docs.find((d) => d.subsessionId === ROUNDS[0]);
  assert.deepEqual(first.images, images);
  assert.equal(first.featuredImage, images[1].url);
  assert.deepEqual(docs.find((d) => d.subsessionId === LONG_BEACH).images, []);
});

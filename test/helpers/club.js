// The test set: the Fall 2026 championship (six rounds) and the Long Beach
// single session, as files in data/. Shared by the in-memory tests and the
// test against a real stack.
import { readFileSync } from 'node:fs';
import { loadPointsFormats } from '../../src/lib/server/points/index.js';
import { createSeason, seasonDate } from '../../src/lib/server/season.js';
import { createChampionship, updateChampionship } from '../../src/lib/server/club/championships.js';
import { uploadEvent } from '../../src/lib/server/upload/index.js';

export const eventFile = (id) => readFileSync(new URL(`../../data/eventresult-${id}.json`, import.meta.url));

/** The six rounds of Fall 2026, in round order, and Long Beach. */
export const ROUNDS = [88714493, 88888269, 89058005, 89227314, 89399910, 89569309];
export const NO_HEAT_ROUND = 5;       // Road America ran qualifying and one race
export const LONG_BEACH = 90244665;

// The schedule and rules are the live site's own: Fast Four v1, one dropped
// round, double points at the finale. Winter 26/27 starts where the live
// site's does. The live site has no Fall 2026 season, so its start date here
// is the test's own choice.
export const SCHEDULE = [
  { track: 'Lime Rock - Classic', date: '9/17' }, { track: 'Sebring - Club', date: '9/24' }, { track: 'Homestead Miami - Road Course B', date: '10/1' },
  { track: 'Belle Isle', date: '10/8' }, { track: 'Road America', date: '10/15' }, { track: 'Knockhill - Reverse', date: '10/22', doublePoints: true },
];

export async function setUpClub() {
  await loadPointsFormats();
  await createSeason({ name: 'Fall 2026', startsAt: seasonDate('2026-09-01') });
  await createSeason({ name: 'Winter 26/27', startsAt: seasonDate('2026-10-24') });
  await createChampionship({ slug: 'fall-2026', name: 'Fall 2026', season: 'fall-2026', pointsFormat: 'fast-four/v1', droppedRounds: 1, rounds: 6 });
  await updateChampionship('fall-2026', { schedule: SCHEDULE });
}

export const uploadRound = (round) => uploadEvent(eventFile(ROUNDS[round - 1]), { kind: 'championship-round', championship: 'fall-2026', round });
export const uploadLongBeach = (extra = {}) => uploadEvent(eventFile(LONG_BEACH), { kind: 'single-session', pointsFormat: 'incremental/v1', ...extra });

/** The live site's Fall 2026 standings, one array of strings per driver. */
export const liveStandings = () => readFileSync(new URL('../fixtures/fall-2026-standings.txt', import.meta.url), 'utf8')
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('|').map((c) => c.trim()));

/**
 * One difference from the live site, and it is the rule that qualifying pays
 * only on an invert. Round 5 at Road America had no heat and its feature
 * started in qualifying order, so its qualifying pays nothing when the round
 * is uploaded now. The live site stored that round before the rule, with
 * 7-5-3-1 for its four quickest qualifiers. What that changes, per driver:
 * column 2 is the total, 3 the round points, 4 the dropped rounds and 5 the
 * qualifying points (see standingsRow).
 */
export const ROUND_5_WITHOUT_QUALIFYING_POINTS = {
  74088: { 2: '153', 3: '1:23 2:26 3:26 4:26 5:21 6:52', 4: '[5]', 5: '29' },   // Nick Beaver, pole: 7 fewer, and round 5 is now his drop
  602318: { 2: '19', 3: '5:19', 5: '0' },                                        // William Hammesfahr Jr, 2nd: 5 fewer
  37498: { 2: '132', 3: '2:15 3:26 4:26 5:13 6:52', 5: '26' },                   // Connor Cantrell, 3rd: 3 fewer
  521647: { 2: '49', 3: '1:19 2:12 3:5 4:4 5:9 6:0', 5: '6' },                   // Bryce Dickman, 4th: 1 fewer
};

/** The live site's table as an upload made today gives it: the live rows, less what Round 5's qualifying paid. */
export const standingsAsUploadedNow = () => liveStandings().map((row) => {
  const want = [...row];
  for (const [column, value] of Object.entries(ROUND_5_WITHOUT_QUALIFYING_POINTS[row[0]] ?? {})) want[column] = value;
  return want;
});

/** One row of our standings, in the same columns. */
export const standingsRow = (r) => [
  r.custId, r.displayName, r.total, Object.entries(r.rounds).map(([k, v]) => `${k}:${v}`).join(' '), `[${r.dropped.join(',')}]`,
  r.qualifying, r.sprint, r.feature, r.poles, r.sprintWins, r.featureWins, r.lapsLed, r.starts, r.fastFours, r.positionsGained, r.wins, r.top5, r.top10,
].map(String);

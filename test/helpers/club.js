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

/** One row of our standings, in the same columns. */
export const standingsRow = (r) => [
  r.custId, r.displayName, r.total, Object.entries(r.rounds).map(([k, v]) => `${k}:${v}`).join(' '), `[${r.dropped.join(',')}]`,
  r.qualifying, r.sprint, r.feature, r.poles, r.sprintWins, r.featureWins, r.lapsLed, r.starts, r.fastFours, r.positionsGained, r.wins, r.top5, r.top10,
].map(String);

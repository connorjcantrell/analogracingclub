// Demo mode: the whole site on data held in memory, for looking around and
// signing in without Docker, Fluree, the file store, a .env or an accounts
// file.
//
//   npm run demo          (the dev server with ARC_DEMO=1)
//
// What it starts with:
//   - the graph and the file store in memory (see ../graph and ../store), so
//     nothing is read from or written to Fluree or the store;
//   - the Fall 2026 championship (six rounds) and the Long Beach single
//     session, uploaded from data/ through the same path the admin page uses,
//     and an empty Winter Series to try a schedule poll on;
//   - one open car poll with a few ballots already placed, and the Winter
//     Series' schedule being voted on: the opening and final rounds in two
//     polls held together, and the rounds between in one;
//   - two placeholder accounts in an accounts file that is also in memory:
//     an admin linked to one driver and a plain driver account (see ACCOUNTS).
//
// Everything is gone when the server stops, and comes back as it was on the
// next start.
//
// The placeholder sign-ins below are test values for this mode only. They are
// made in memory, never in data/accounts.sqlite, and the built server refuses
// to start in demo mode (see src/hooks.server.js), so they cannot exist on
// the deployed site.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useGraph, memoryGraph } from '../graph/index.js';
import { useStore, memoryStore } from '../store/index.js';
import { createSeason, seasonDate, listSeasons } from '../season.js';
import { createChampionship, updateChampionship } from '../club/championships.js';
import { uploadEvent } from '../upload/index.js';
import { createPoll, updatePoll, saveBallot } from '../poll/index.js';
import { slugify } from '../club/index.js';
import { createAccount } from '../account/auth.js';

export const DEMO = process.env.ARC_DEMO === '1';

// The placeholder sign-ins. One password for both; the sign-in page shows
// them while the site runs in demo mode.
const PASSWORD = 'analog-demo';
export const ACCOUNTS = [
  { role: 'Admin', name: 'Connor Cantrell', email: 'connor@demo.test', admin: true, driverId: 37498 },
  { role: 'Driver', name: 'Nick Beaver', email: 'nick@demo.test', admin: false, driverId: 74088 },
];

/** What the sign-in page shows in demo mode: who can sign in, and with what. Null outside it. */
export const demoSignIns = () => (DEMO ? { password: PASSWORD, accounts: ACCOUNTS.map(({ role, name, email }) => ({ role, name, email })) } : null);

/**
 * Better Auth's settings in demo mode: an accounts file in memory and a
 * signing secret made up at each start, so a demo session is worth nothing
 * anywhere else and nothing is read from the environment.
 */
export const demoAuthOptions = () => ({ file: ':memory:', secret: randomBytes(32).toString('hex') });

/** Make the placeholder accounts in a new (in-memory) accounts file. */
export async function seedDemoAccounts(auth) {
  for (const { name, email, admin, driverId } of ACCOUNTS) await createAccount(auth, { email, password: PASSWORD, name, admin, driverId });
  console.log(`\n  Demo mode. Sign in at /login as:\n${ACCOUNTS.map((a) => `    ${a.role.padEnd(6)} ${a.email}  (${a.name})`).join('\n')}\n    Password for both: ${PASSWORD}\n`);
}

/** Point the app at a graph and a file store held in memory. Call before anything reads either. */
export function useDemoStores() {
  useGraph(memoryGraph());
  useStore(memoryStore());
}

// The Fall 2026 championship as the club ran it: Fast Four v1, one dropped
// round, double points at the finale. The files are the repo's own test set.
const ROUNDS = [88714493, 88888269, 89058005, 89227314, 89399910, 89569309];
const LONG_BEACH = 90244665;
const SCHEDULE = [
  { track: 'Lime Rock - Classic', date: '9/17' }, { track: 'Sebring - Club', date: '9/24' }, { track: 'Homestead Miami - Road Course B', date: '10/1' },
  { track: 'Belle Isle', date: '10/8' }, { track: 'Road America', date: '10/15' }, { track: 'Knockhill - Reverse', date: '10/22', doublePoints: true },
];
const eventFile = (id) => readFileSync(join(process.cwd(), 'data', `eventresult-${id}.json`));

// Named as the car catalog names them, which is how the admin's picker writes
// them, so the poll page finds their pictures.
const CARS = ['Supercars Gen 3', 'NASCAR Legends (1987)', 'Lotus 49', 'Lotus 79', 'Mazda MX-5 Cup', 'Legends', 'Late Model Stock', 'Street Stock'];
// The Winter Series' schedule, named as the track catalog names its layouts.
const TRACKS = ['Road America - Full Course', 'Sebring International Raceway - International', 'Lime Rock Park - Classic', 'Knockhill Racing Circuit - International', 'Summit Point Raceway - Summit Point Raceway',
  'Oulton Park Circuit - Fosters', 'Watkins Glen International - Classic Boot', 'Virginia International Raceway - Full Course', 'Mid-Ohio Sports Car Course - Full Course', 'Brands Hatch Circuit - Indy'];
const on = (label, n) => ({ [slugify(label)]: n });
// A few drivers have already placed their stake points; the two with demo accounts have not.
const BALLOTS = [
  [118581, { 'lotus-49': 15 }], [17869, { 'nascar-legends-1987': 6, legends: 4 }], [1126243, { 'supercars-gen-3': 5, 'lotus-79': 2 }],
  [1142650, { 'lotus-79': 6 }], [16632, { legends: 6 }], [886440, { 'nascar-legends-1987': 4 }],
];

/**
 * The club's test set, through the same upload path the admin page uses: the
 * Fall 2026 and Winter 26/27 seasons, the Fall 2026 championship with its
 * schedule and six rounds, and the Long Beach single session. The points
 * formats are loaded first.
 */
export async function seedClub() {
  await createSeason({ name: 'Fall 2026', startsAt: seasonDate('2026-09-01') });
  await createSeason({ name: 'Winter 26/27', startsAt: seasonDate('2026-10-24') });
  await createChampionship({ slug: 'fall-2026', name: 'Fall 2026', season: 'fall-2026', pointsFormat: 'fast-four/v1', droppedRounds: 1, rounds: 6 });
  await updateChampionship('fall-2026', { schedule: SCHEDULE });
  for (const [i, id] of ROUNDS.entries()) await uploadEvent(eventFile(id), { kind: 'championship-round', championship: 'fall-2026', round: i + 1 });
  await uploadEvent(eventFile(LONG_BEACH), { kind: 'single-session', pointsFormat: 'incremental/v1' });
}

/**
 * For a test stack (TEST_SEED=1 in .env.test, see ../config.js): put the test
 * set into the real graph and file store, once. A graph that already has a
 * season is left alone, whatever is in it. True when it seeded.
 */
export async function seedIfEmpty() {
  if ((await listSeasons()).length) return false;
  await seedClub();
  console.log('  Test stack seeded: Fall 2026 (six rounds) and the Long Beach single session, from data/.');
  return true;
}

/** Fill the (in-memory) graph for the demo: the test set, an empty Winter Series and a poll. */
export async function seedDemoClub() {
  await seedClub();
  await createChampionship({ slug: 'winter-series', name: 'Winter Series', season: 'winter-26-27', pointsFormat: 'fast-four/v2', droppedRounds: 1, rounds: 6 });

  const week = 7 * 24 * 60 * 60 * 1000;
  // The schedule polls: the opening and final rounds in two polls held
  // together, and the rounds between in one. Each has the admin's note.
  // Held together: the same window, so the two are shown side by side.
  const opensNow = new Date();
  const closesSoon = new Date(Date.now() + 5 * week / 7);
  const { polls: [opening] } = await createPoll({ kind: 'schedule-poll', name: 'Winter schedule, round 1', championship: 'winter-series', rounds: '1', options: TRACKS, opensAt: opensNow, closesAt: closesSoon, stakeSeason: 'fall-2026' });
  const { polls: [final] } = await createPoll({ kind: 'schedule-poll', name: 'Winter schedule, round 6', championship: 'winter-series', rounds: '6', options: TRACKS, opensAt: opensNow, closesAt: closesSoon, stakeSeason: 'fall-2026' });
  await updatePoll(opening, { note: 'The opener. Somewhere most of the grid already knows, so the first heat is about racing and not about learning the track.' });
  await updatePoll(final, { note: 'The finale, with double points on the line. Vote for the track you want the title decided on.' });
  const { polls: [middle] } = await createPoll({ kind: 'schedule-poll', name: 'Winter schedule, rounds 2 to 5', championship: 'winter-series', rounds: '2-5', options: TRACKS, closesAt: new Date(Date.now() + 6 * week / 7), stakeSeason: 'fall-2026',
    note: 'Four rounds from one vote. Spread your points across the tracks you want; the top four get a round each.' });
  for (const [custId, allocations] of [[118581, on(TRACKS[0], 9)], [17869, { ...on(TRACKS[2], 4), ...on(TRACKS[0], 3) }], [1142650, on(TRACKS[5], 6)]]) await saveBallot(opening, custId, allocations);
  for (const [custId, allocations] of [[118581, on(TRACKS[0], 6)], [17869, on(TRACKS[6], 7)], [16632, on(TRACKS[7], 5)]]) await saveBallot(final, custId, allocations);
  for (const [custId, allocations] of [[118581, { ...on(TRACKS[1], 6), ...on(TRACKS[6], 5) }], [17869, { ...on(TRACKS[2], 5), ...on(TRACKS[8], 4) }], [1142650, { ...on(TRACKS[5], 4), ...on(TRACKS[1], 2) }], [886440, on(TRACKS[9], 4)]]) await saveBallot(middle, custId, allocations);
  const { polls: [slug] } = await createPoll({ kind: 'car-poll', name: 'Winter car poll (demo)', options: CARS, winnerCount: 4, closesAt: new Date(Date.now() + week), stakeSeason: 'fall-2026' });
  for (const [custId, allocations] of BALLOTS) await saveBallot(slug, custId, allocations);
}

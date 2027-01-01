// Demo mode (`npm run demo`): the site on data held in memory, with two
// placeholder accounts. This checks what it starts with, and that none of it
// exists unless the mode is switched on.
import './helpers/accounts-env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEMO, ACCOUNTS, demoSignIns, demoAuthOptions, seedDemoAccounts, useDemoStores, seedDemoClub, seedIfEmpty } from '../src/lib/server/demo/index.js';
import { createAuth, migrate, listAccounts, accountOf, holds } from '../src/lib/server/account/auth.js';
import { loadPointsFormats } from '../src/lib/server/points/index.js';
import { forgetSnapshot, snapshot } from '../src/lib/server/read/index.js';
import { computeStandings } from '../src/lib/server/standings/index.js';
import { computeStake } from '../src/lib/server/stake/index.js';
import { forgetPolls, pollsFor } from '../src/lib/server/poll/index.js';
import { graph } from '../src/lib/server/graph/index.js';
import { loadCatalog, forgetPictures } from '../src/lib/server/catalog/index.js';

test('demo mode is off unless ARC_DEMO=1, and then the sign-in page is told nothing', () => {
  assert.equal(DEMO, false);
  assert.equal(demoSignIns(), null);
});

test('the built server refuses to start in demo mode, and the dev server keeps the admin area closed in it', () => {
  const hooks = readFileSync(new URL('../src/hooks.server.js', import.meta.url), 'utf8');
  assert.match(hooks, /if \(DEMO && !dev && !building\) throw new Error\(/);
  assert.match(hooks, /gate\(\{ account, dev: dev && !DEMO,/);
});

test('the placeholder accounts: an admin linked to a driver and a plain driver account, in an accounts file held in memory', async () => {
  const options = demoAuthOptions();
  assert.equal(options.file, ':memory:');
  // The signing secret is made up at each start: no two starts share one.
  assert.match(options.secret, /^[0-9a-f]{64}$/);
  assert.notEqual(options.secret, demoAuthOptions().secret);

  const log = console.log;
  console.log = () => {};
  const auth = createAuth({ ...options, baseURL: 'http://localhost', logger: { disabled: true } });
  await migrate(auth);
  try { await seedDemoAccounts(auth); } finally { console.log = log; }

  const accounts = await listAccounts(auth);
  assert.deepEqual(accounts.map((a) => [a.email, a.driverId, holds(a, 'admin')]).sort(), [['connor@demo.test', 37498, true], ['nick@demo.test', 74088, false]]);
  // Each signs in with the placeholder the seed file holds, and with nothing else.
  const source = readFileSync(new URL('../src/lib/server/demo/index.js', import.meta.url), 'utf8');
  const password = source.match(/const PASSWORD = '([^']+)';/)[1];
  for (const { email, admin } of ACCOUNTS) {
    const res = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
    assert.equal(res.status, 200, email);
    const session = await auth.api.getSession({ headers: new Headers({ cookie: res.headers.get('set-cookie').split(';')[0] }) });
    assert.equal(holds(accountOf(session), 'admin'), admin);
    assert.equal((await auth.api.signInEmail({ body: { email, password: `${password}!` }, asResponse: true })).status, 401);
  }
});

test('the club it starts with: Fall 2026, Long Beach, an empty Winter Series, one open car poll and the Winter schedule being voted on', async () => {
  useDemoStores(); forgetSnapshot(); forgetPolls();
  await loadPointsFormats();
  await seedDemoClub();
  const { docs, championships } = await snapshot();
  assert.equal(docs.length, 7);
  assert.deepEqual(championships.map((c) => [c.slug, c.roundsUploaded, c.roundsSpecified]).sort(), [['fall-2026', 6, 6], ['winter-series', 0, 6]]);
  const { standings } = await computeStandings({ seriesSlug: 'fall-2026' });
  assert.deepEqual([standings.length, standings[0].displayName, standings[0].total], [20, 'Nick Beaver', 153]);
  assert.equal((await computeStake({ seasonSlug: 'fall-2026' })).pool, 1078);

  const all = await pollsFor({ admin: true });
  const [poll] = all;
  // The Winter Series' schedule: the opening and final rounds in two polls held together, each with its note, and the rounds between in one.
  const schedule = all.filter((p) => p.kind === 'schedule-poll').sort((a, b) => a.rounds[0] - b.rounds[0]);
  assert.deepEqual(schedule.map((p) => [p.slug, p.rounds, p.status, Boolean(p.note)]), [['winter-schedule-round-1', [1], 'open', true], ['winter-schedule-rounds-2-to-5', [2, 3, 4, 5], 'open', true], ['winter-schedule-round-6', [6], 'open', true]]);
  assert.equal(schedule[0].group, schedule[2].group);
  assert.notEqual(schedule[0].note, schedule[2].note);
  assert.deepEqual([poll.kind, poll.status, poll.winnerCount, poll.options.length, poll.ballots, poll.placed, poll.held], ['car-poll', 'open', 4, 8, 6, 48, 100]);
  // The two demo accounts' drivers hold stake points and have not placed them yet.
  const mine = new Map(poll.admin.drivers.map((d) => [d.custId, d]));
  assert.deepEqual([mine.get(74088).points, mine.get(74088).allocations, mine.get(37498).points, mine.get(37498).allocations], [20, null, 10, null]);
  // All of it is in memory: the graph in use is not Fluree.
  assert.equal(typeof graph().stats?.reread, 'undefined');
});

test('a test stack is seeded once: an empty graph gets the test set, and a graph with a season is left alone', async () => {
  useDemoStores(); forgetSnapshot(); forgetPolls();
  await loadPointsFormats();
  const log = console.log; console.log = () => {};
  try {
    assert.equal(await seedIfEmpty(), true);
    const before = await graph().version();
    assert.equal(await seedIfEmpty(), false);
    assert.equal(await graph().version(), before);
  } finally { console.log = log; }
  const { docs, championships } = await snapshot();
  assert.equal(docs.length, 7);
  // The events only: no Winter Series and no poll, which belong to the demo.
  assert.deepEqual(championships.map((c) => [c.slug, c.roundsUploaded]), [['fall-2026', 6]]);
  assert.deepEqual(await pollsFor({ admin: true }), []);
});

test('a running poll is shown at the top of the home page and has a page of its own; a page lists the polls running and closed lately', async () => {
  useDemoStores(); forgetSnapshot(); forgetPolls();
  await loadPointsFormats();
  const log = console.log; console.log = () => {};
  try { await seedDemoClub(); } finally { console.log = log; }
  const driver = { id: 'a-74088', email: 'nick@demo.test', privileges: [], driverId: 74088 };
  // Home: the open poll, and for a signed-in driver how many stake points they have placed.
  const home = await import('../src/routes/+page.server.js');
  // The two polls for the opening and final rounds are one entry, as they are one page.
  assert.deepEqual((await home.load({ locals: {} })).polls.map((p) => [p.slug, p.name, p.points]), [
    ['winter-car-poll-demo', 'Winter car poll (demo)', null],
    ['winter-schedule-rounds-2-to-5', 'Winter Series: rounds 2 to 5', null],
    ['winter-schedule-round-1', 'Winter Series: opening and final rounds', null],
  ]);
  // And who leads each now: the top of the tally, three at most; for polls held together, each round's leader.
  const seen = (await home.load({ locals: {} })).polls;
  assert.deepEqual(seen[0].leading, ['Lotus 49', 'NASCAR Legends (1987)', 'Legends']);
  assert.deepEqual(seen[2].leading, ['round 1 Road America - Full Course', 'round 6 Watkins Glen International - Classic Boot']);
  // A driver's stake points, added up across polls held together.
  assert.deepEqual((await home.load({ locals: { account: driver } })).polls.map((p) => [p.points, p.placed]), [[20, 0], [20, 0], [40, 0]]);
  // Its own page, by its address.
  const one = await import('../src/routes/polls/[slug]/+page.server.js');
  // The page asks for this again every few seconds under the name it declares, which keeps its tally live.
  const named = [];
  const depends = (name) => named.push(name);
  const data = await one.load({ locals: { account: driver }, params: { slug: 'winter-car-poll-demo' }, depends });
  assert.deepEqual([data.poll.name, data.polls.length, data.polls[0].status, data.signedIn, data.linked], ['Winter car poll (demo)', 1, 'open', true, true]);
  assert.deepEqual(named, ['arc:poll']);
  // The tally as it stands, for a driver who has placed nothing yet.
  assert.deepEqual(data.polls[0].standing.slice(0, 4).map((r) => [r.label, r.points]), [['Lotus 49', 15], ['NASCAR Legends (1987)', 10], ['Legends', 10], ['Lotus 79', 8]]);
  assert.deepEqual([data.polls[0].mine.points, data.polls[0].mine.placed], [20, 0]);
  // Each option comes with a picture where the catalogs have one for its name, and none where they are not loaded.
  assert.ok(data.polls[0].options.every((o) => o.image === null));
  forgetPictures();
  await loadCatalog();
  const pictured = await one.load({ locals: {}, params: { slug: 'winter-car-poll-demo' }, depends });
  const images = pictured.polls[0].options.map((o) => o.image);
  assert.match(images[0], /^\/catalog\/cars\/supercars-.+\.jpg$/);
  assert.equal(images[2], '/catalog/cars/classic-lotus-49.jpg');
  assert.ok(images.every((i) => i?.startsWith('/catalog/cars/')), 'every car in the demo poll is named as the catalog names it');
  await assert.rejects(async () => one.load({ locals: {}, params: { slug: 'no-such-poll' }, depends }), (e) => e.status === 404);
  // The opening round's page brings the final round's poll with it.
  const rounds = await one.load({ locals: {}, params: { slug: 'winter-schedule-round-6' }, depends });
  assert.deepEqual(rounds.polls.map((p) => p.slug).sort(), ['winter-schedule-round-1', 'winter-schedule-round-6']);
  // /polls lists the polls running, and those closed lately, each linking to its own page.
  const index = await import('../src/routes/polls/+page.server.js');
  const listing = await index.load({ locals: { account: driver } });
  assert.deepEqual(listing.active.map((p) => p.slug).sort(), ['winter-car-poll-demo', 'winter-schedule-round-1', 'winter-schedule-round-6', 'winter-schedule-rounds-2-to-5']);
  assert.deepEqual(listing.recent, []);
  assert.deepEqual([listing.signedIn, listing.linked], [true, true]);
  // And the nav has a Polls entry.
  assert.match(readFileSync(new URL('../src/lib/Layout.svelte', import.meta.url), 'utf8'), /label: 'Polls'/);
});

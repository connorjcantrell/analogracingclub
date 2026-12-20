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

test('the club it starts with: Fall 2026, Long Beach, an empty Winter Series and one open car poll', async () => {
  useDemoStores(); forgetSnapshot(); forgetPolls();
  await loadPointsFormats();
  await seedDemoClub();
  const { docs, championships } = await snapshot();
  assert.equal(docs.length, 7);
  assert.deepEqual(championships.map((c) => [c.slug, c.roundsUploaded, c.roundsSpecified]).sort(), [['fall-2026', 6, 6], ['winter-series', 0, 6]]);
  const { standings } = await computeStandings({ seriesSlug: 'fall-2026' });
  assert.deepEqual([standings.length, standings[0].displayName, standings[0].total], [20, 'Nick Beaver', 153]);
  assert.equal((await computeStake({ seasonSlug: 'fall-2026' })).pool, 1078);

  const [poll] = await pollsFor({ admin: true });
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

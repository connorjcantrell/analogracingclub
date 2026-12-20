// Driver accounts: an account linked to a driver, made by invitation. The
// passwords here are throwaway test values, and every accounts file is a
// fresh one in the temp folder.
import './helpers/accounts-env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { betterAuth } from 'better-auth';
import { admin as adminPlugin } from 'better-auth/plugins';
import { getMigrations } from 'better-auth/db/migration';
import { accountOf, accountOfDriver, createAccount, createAuth, linkDriver, listAccounts, migrate, removeAccount } from '../src/lib/server/account/auth.js';
import { INVITATION_DAYS, acceptInvitation, createInvitation, findInvitation, listInvitations, revokeInvitation } from '../src/lib/server/account/invitations.js';
import { rosterOf } from '../src/lib/server/account/roster.js';
import { useGraph, memoryGraph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { forgetSnapshot } from '../src/lib/server/read/index.js';
import { setUpClub, uploadRound } from './helpers/club.js';
import { setRequestEvent } from './helpers/app/server.js';

const SECRET = 'test-only-secret-test-only-secret-000';
const GOOD = 'correct horse battery staple';
const fresh = () => join(mkdtempSync(join(tmpdir(), 'arc-accounts-')), 'accounts.sqlite');
const file = fresh();
const auth = createAuth({ file, secret: SECRET, baseURL: 'http://localhost', logger: { disabled: true } });
await migrate(auth);
const signIn = (email, password) => auth.api.signInEmail({ body: { email, password }, asResponse: true });
const sessionOf = async (res) => auth.api.getSession({ headers: new Headers({ cookie: res.headers.get('set-cookie').split(';')[0] }) });

const NB = 74088, CT = 118581, CC = 37498;

test('an account can be linked to a driver, and a driver has at most one account', async () => {
  const plain = await createAccount(auth, { email: 'admin@example.com', password: GOOD, admin: true });
  assert.equal(plain.driverId, null);
  const made = await createAccount(auth, { email: 'nb@example.com', password: GOOD, name: 'N B', driverId: NB });
  assert.equal(made.driverId, NB);
  assert.deepEqual(made.privileges, []);
  // The session says which driver the account is.
  assert.equal(accountOf(await sessionOf(await signIn('nb@example.com', GOOD))).driverId, NB);
  assert.equal((await accountOfDriver(auth, NB)).email, 'nb@example.com');
  assert.equal(await accountOfDriver(auth, CT), null);
  await assert.rejects(createAccount(auth, { email: 'second@example.com', password: GOOD, driverId: NB }), /that driver already has an account/);
  await assert.rejects(createAccount(auth, { email: 'bad@example.com', password: GOOD, driverId: 'someone' }), /named by their iRacing customer id/);
  assert.equal((await listAccounts(auth)).length, 2);
});

test('the admin can link an existing account to a driver, move it and unlink it', async () => {
  const adminAccount = (await listAccounts(auth)).find((a) => a.email === 'admin@example.com');
  assert.equal((await linkDriver(auth, adminAccount.id, CC)).driverId, CC);
  // The link shows in the admin's next session without signing in again.
  const session = await signIn('admin@example.com', GOOD);
  assert.deepEqual([accountOf(await sessionOf(session)).driverId, accountOf(await sessionOf(session)).privileges], [CC, ['admin']]);
  await assert.rejects(linkDriver(auth, adminAccount.id, NB), /that driver already has an account/);
  assert.equal((await linkDriver(auth, adminAccount.id, CC)).driverId, CC); // linking to the same driver again is fine
  assert.equal((await linkDriver(auth, adminAccount.id, null)).driverId, null);
  assert.equal(accountOf(await sessionOf(session)).driverId, null);
  await assert.rejects(linkDriver(auth, 'no-such-id', CC), /no such account/);
});

test('removing an account signs it out everywhere and frees its driver', async () => {
  const made = await createAccount(auth, { email: 'gone@example.com', password: GOOD, driverId: CT });
  const session = await signIn('gone@example.com', GOOD);
  assert.ok(await sessionOf(session));
  assert.equal((await removeAccount(auth, made.id)).email, 'gone@example.com');
  assert.equal(await sessionOf(session), null);
  assert.equal((await signIn('gone@example.com', GOOD)).status, 401);
  assert.equal(await accountOfDriver(auth, CT), null);
  await assert.rejects(removeAccount(auth, made.id), /no such account/);
});

test('an accounts file made before driver accounts gains the driver link and keeps its accounts', async () => {
  const old = fresh();
  // The accounts file as the first version of the site made it: no driver column, no invitations.
  const before = betterAuth({ baseURL: 'http://localhost', secret: SECRET, database: new DatabaseSync(old), emailAndPassword: { enabled: true, disableSignUp: true }, logger: { disabled: true }, plugins: [adminPlugin()] });
  await (await getMigrations(before.options)).runMigrations();
  await before.api.createUser({ body: { email: 'first@example.com', password: GOOD, name: 'First', role: 'admin' } });

  const now = createAuth({ file: old, secret: SECRET, baseURL: 'http://localhost', logger: { disabled: true } });
  await migrate(now);
  await migrate(now); // running it again changes nothing
  const [first] = await listAccounts(now);
  assert.deepEqual([first.email, first.privileges, first.driverId], ['first@example.com', ['admin'], null]);
  assert.equal((await now.api.signInEmail({ body: { email: 'first@example.com', password: GOOD }, asResponse: true })).status, 200);
  assert.equal((await linkDriver(now, first.id, CC)).driverId, CC);
  assert.deepEqual(listInvitations(now), []);
});

test('an invitation is a one-time link for one driver, and only its hash is kept', async () => {
  const t0 = new Date('2026-12-20T20:00:00.000Z');
  const inv = await createInvitation(auth, { driverId: CT, now: t0 });
  assert.match(inv.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(inv.expiresAt, '2027-01-03T20:00:00.000Z');
  assert.equal(INVITATION_DAYS, 14);
  assert.equal(findInvitation(auth, inv.token, t0).driverId, CT);
  assert.equal(findInvitation(auth, 'not-a-real-token', t0), null);
  // The accounts file never holds a working link.
  assert.equal(readFileSync(file).includes(inv.token), false);
  assert.deepEqual(listInvitations(auth, t0).map((i) => [i.driverId, i.status]), [[CT, 'open']]);
  assert.equal(Object.hasOwn(listInvitations(auth, t0)[0], 'token'), false);
  // A driver who already has an account is not invited.
  await assert.rejects(createInvitation(auth, { driverId: NB, now: t0 }), /already has an account/);

  // A new invitation for the same driver stops the earlier link working.
  const again = await createInvitation(auth, { driverId: CT, now: t0 });
  assert.equal(findInvitation(auth, inv.token, t0), null);
  assert.ok(findInvitation(auth, again.token, t0));
  assert.equal(listInvitations(auth, t0).length, 1);

  // It works until it expires, and not a moment after.
  assert.ok(findInvitation(auth, again.token, new Date('2027-01-03T19:59:59.000Z')));
  assert.equal(findInvitation(auth, again.token, new Date('2027-01-03T20:00:00.000Z')), null);
  assert.deepEqual(listInvitations(auth, new Date('2027-01-04T00:00:00.000Z')).map((i) => i.status), ['expired']);
  await assert.rejects(acceptInvitation(auth, again.token, { email: 'ct@example.com', password: GOOD, now: new Date('2027-01-05T00:00:00.000Z') }), /not valid any more/);
});

test('accepting an invitation makes the driver\'s own account, once', async () => {
  const t0 = new Date('2026-12-21T20:00:00.000Z');
  const inv = await createInvitation(auth, { driverId: CT, now: t0 });
  // A short password or a taken email fails without using the link up.
  await assert.rejects(acceptInvitation(auth, inv.token, { email: 'ct@example.com', password: 'short', now: t0 }), /at least 8 characters/);
  await assert.rejects(acceptInvitation(auth, inv.token, { email: 'nb@example.com', password: GOOD, now: t0 }), /already exists/i);
  assert.ok(findInvitation(auth, inv.token, t0));

  const account = await acceptInvitation(auth, inv.token, { email: 'ct@example.com', password: GOOD, name: 'C T', now: t0 });
  assert.deepEqual([account.email, account.driverId, account.privileges], ['ct@example.com', CT, []]);
  assert.equal(accountOf(await sessionOf(await signIn('ct@example.com', GOOD))).driverId, CT);
  // The link is spent.
  assert.equal(findInvitation(auth, inv.token, t0), null);
  await assert.rejects(acceptInvitation(auth, inv.token, { email: 'other@example.com', password: GOOD, now: t0 }), /not valid any more/);
  const [used] = listInvitations(auth, t0);
  assert.deepEqual([used.status, used.accountId], ['used', account.id]);
  // A used invitation cannot be withdrawn; an open one can.
  assert.equal(revokeInvitation(auth, used.id), false);
  const open = await createInvitation(auth, { driverId: 17869, now: t0 });
  assert.equal(revokeInvitation(auth, open.id), true);
  assert.equal(findInvitation(auth, open.token, t0), null);
});

test('the admin\'s roster puts drivers, accounts and invitations side by side', () => {
  const out = rosterOf({
    drivers: [{ custId: 1, displayName: 'One' }, { custId: 2, displayName: 'Two' }, { custId: 3, displayName: 'Three' }, { custId: 4, displayName: 'Four' }],
    accounts: [{ id: 'a', email: 'one@example.com', privileges: [], driverId: 1 }, { id: 'b', email: 'admin@example.com', privileges: ['admin'], driverId: null }],
    invitations: [
      { id: 9, driverId: 2, status: 'open', expiresAt: 'x' }, { id: 8, driverId: 3, status: 'expired', expiresAt: 'y' },
      { id: 7, driverId: 1, status: 'used', expiresAt: 'z' },
    ],
  });
  assert.deepEqual(out.drivers.map((d) => [d.custId, d.account?.email ?? null, d.invitation?.status ?? null]), [[1, 'one@example.com', null], [2, null, 'open'], [3, null, 'expired'], [4, null, null]]);
  assert.deepEqual(out.unlinked, [{ id: 'b', email: 'admin@example.com', admin: true }]);
});

// ---------------------------------------------------------------------------
// Through the site's own routes and pages
// ---------------------------------------------------------------------------

const routes = {
  invitations: await import('../src/routes/api/admin/invitations/+server.js'),
  invitation: await import('../src/routes/api/admin/invitations/[id]/+server.js'),
  accounts: await import('../src/routes/api/admin/accounts/+server.js'),
  account: await import('../src/routes/api/admin/accounts/[id]/+server.js'),
  join: await import('../src/routes/join/[token]/+page.server.js'),
  profile: await import('../src/routes/profile/+page.server.js'),
  layout: await import('../src/routes/+layout.server.js'),
};
const { siteAuth, accountsReady, accountFrom } = await import('../src/lib/server/account/site.js');

const json = (method, body) => new Request('http://arc.test/', { method, headers: { 'content-type': 'application/json' }, body: body == null ? undefined : JSON.stringify(body) });
const reply = async (res) => ({ status: res.status, body: await res.json() });
const url = new URL('http://arc.test/');
// A browser's request as SvelteKit hands it to a page: a form, cookies that can be set, an address.
function pageEvent({ token, form = null, cookie = '', account = null, ip = '203.0.113.5' }) {
  const set = new Map();
  const body = form ? new URLSearchParams(form) : undefined;
  const event = {
    params: { token }, url, locals: { account },
    request: new Request('http://arc.test/', { method: form ? 'POST' : 'GET', headers: { ...(cookie ? { cookie } : {}), ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body }),
    getClientAddress: () => ip,
    cookies: { set: (name, value) => set.set(name, value), get: (name) => set.get(name) },
    set,
  };
  setRequestEvent(event);
  return event;
}
// SvelteKit signals a redirect by throwing it.
const redirected = async (fn) => { try { await fn(); } catch (e) { return { status: e.status, location: e.location }; } return null; };

test('the admin invites a driver from the registry and gets a link to pass on', async () => {
  useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot();
  await setUpClub();
  for (let r = 1; r <= 6; r += 1) await uploadRound(r);
  await accountsReady();

  const unknown = await reply(await routes.invitations.POST({ request: json('POST', { driverId: 999 }), url }));
  assert.deepEqual([unknown.status, unknown.body.error], [404, 'that driver is not in the driver registry']);
  const res = await reply(await routes.invitations.POST({ request: json('POST', { driverId: NB }), url }));
  assert.equal(res.status, 200, res.body.error);
  assert.match(res.body.link, /^http:\/\/arc\.test\/join\/[A-Za-z0-9_-]{43}$/);
  assert.deepEqual([res.body.displayName, res.body.days], ['Nick Beaver', 14]);

  const roster = (await reply(await routes.accounts.GET())).body;
  assert.equal(roster.drivers.length, 20);
  assert.deepEqual(roster.drivers.find((d) => d.custId === NB).invitation.status, 'open');
  assert.equal(roster.drivers.filter((d) => d.account).length, 0);
  assert.deepEqual(roster.unlinked, []);
  globalThis.joinToken = res.body.link.split('/').pop();
});

test('the driver opens the link, chooses an email and password, and is signed in to their profile', async () => {
  const token = globalThis.joinToken;
  // The page names the driver the invitation is for.
  const page = await routes.join.load(pageEvent({ token }));
  assert.deepEqual([page.valid, page.displayName, page.signedInAs], [true, 'Nick Beaver', null]);
  assert.deepEqual((await routes.join.load(pageEvent({ token: 'x'.repeat(43) }))).valid, false);

  // Two passwords that differ, then one too short: the link still works after each.
  let failed = await routes.join.actions.default(pageEvent({ token, form: { email: 'nick@example.com', password: GOOD, again: 'something else' } }));
  assert.deepEqual([failed.status, failed.data.error], [400, 'The two passwords do not match.']);
  failed = await routes.join.actions.default(pageEvent({ token, form: { email: 'nick@example.com', password: 'short', again: 'short' } }));
  assert.match(failed.data.error, /^A password needs at least 8 characters\.$/);

  const event = pageEvent({ token, form: { email: 'nick@example.com', password: GOOD, again: GOOD } });
  assert.deepEqual(await redirected(() => routes.join.actions.default(event)), { status: 303, location: '/profile' });
  // They are signed in: the session cookie was set, and it names their driver.
  const session = [...event.set].find(([name]) => name.endsWith('session_token'));
  assert.ok(session, 'a session cookie was set');
  const account = await accountFrom({ request: new Request('http://arc.test/', { headers: { cookie: `${session[0]}=${session[1]}` } }) });
  assert.deepEqual([account.email, account.driverId, account.privileges], ['nick@example.com', NB, []]);

  // The link is spent.
  assert.equal((await routes.join.load(pageEvent({ token }))).valid, false);
  const second = await routes.join.actions.default(pageEvent({ token, form: { email: 'other@example.com', password: GOOD, again: GOOD } }));
  assert.match(second.data.error, /not valid any more/);
  assert.equal((await listAccounts(siteAuth())).length, 1);

  // Their profile: first of twenty on points in Fall 2026.
  const profile = await routes.profile.load({ locals: { account }, url: new URL('http://arc.test/profile?season=fall-2026') });
  assert.deepEqual([profile.me.email, profile.me.admin, profile.driver.displayName, profile.season.slug], ['nick@example.com', false, 'Nick Beaver', 'fall-2026']);
  assert.deepEqual(profile.view.profile.performance, { rank: 1, of: 20, points: 181 });
  // With no season asked for they see the most recent season they raced in: Winter 26/27 is
  // running now, but only Fall 2026 has events here.
  const byDefault = await routes.profile.load({ locals: { account }, url: new URL('http://arc.test/profile') });
  assert.deepEqual([byDefault.season.slug, byDefault.view.profile.performance.rank], ['fall-2026', 1]);
  // The header gets a name and whether they are an admin, and no email address.
  const layout = await routes.layout.load({ url: new URL('http://arc.test/stake'), locals: { account } });
  assert.deepEqual(layout.account, { name: 'Nick Beaver', admin: false, driverId: NB });
});

test('the profile page is for whoever is signed in; an admin with no driver still gets one', async () => {
  // Nobody signed in: off to sign in, and back to the profile after.
  assert.deepEqual(await redirected(() => routes.profile.load({ locals: { account: null }, url: new URL('http://arc.test/profile') })), { status: 303, location: '/login?returnTo=%2Fprofile' });
  const adminAccount = await createAccount(siteAuth(), { email: 'admin@example.com', password: GOOD, admin: true });
  const page = await routes.profile.load({ locals: { account: adminAccount }, url: new URL('http://arc.test/profile') });
  assert.deepEqual([page.me.admin, page.driver, page.view], [true, null, null]);
  assert.deepEqual((await routes.layout.load({ url: new URL('http://arc.test/'), locals: { account: adminAccount } })).account, { name: 'admin@example.com', admin: true, driverId: null });
  assert.equal((await routes.layout.load({ url: new URL('http://arc.test/'), locals: {} })).account, null);

  // The admin links their own account to their driver from the admin page, and can then be unlinked.
  let res = await reply(await routes.account.PATCH({ params: { id: adminAccount.id }, request: json('PATCH', { driverId: CC }) }));
  assert.deepEqual([res.status, res.body.driverId], [200, CC]);
  res = await reply(await routes.account.PATCH({ params: { id: adminAccount.id }, request: json('PATCH', { driverId: NB }) }));
  assert.deepEqual([res.status, res.body.error], [400, 'that driver already has an account']);
  const roster = (await reply(await routes.accounts.GET())).body;
  assert.deepEqual(roster.drivers.find((d) => d.custId === CC).account, { id: adminAccount.id, email: 'admin@example.com', admin: true });
  // An admin cannot remove the account they are signed in with, but can remove another.
  res = await reply(await routes.account.DELETE({ params: { id: adminAccount.id }, locals: { account: adminAccount } }));
  assert.deepEqual([res.status, res.body.error], [400, 'this is the account you are signed in with']);
  const nick = (await listAccounts(siteAuth())).find((a) => a.email === 'nick@example.com');
  res = await reply(await routes.account.DELETE({ params: { id: nick.id }, locals: { account: adminAccount } }));
  assert.deepEqual([res.status, res.body.removed], [200, 'nick@example.com']);
  assert.equal((await reply(await routes.invitation.DELETE({ params: { id: '12345' } }))).status, 404);
});

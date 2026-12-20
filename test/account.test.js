import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { accountOf, createAccount, createAuth, holds, listAccounts, migrate, privilegesOf, setPassword } from '../src/lib/server/account/auth.js';
import { gate, isLoopback, safeReturnTo } from '../src/lib/server/account/gate.js';
import { loginLocked, recordLogin } from '../src/lib/server/account/throttle.js';

// Each run gets its own accounts file in the system's temp folder, so no test
// touches a real account. The passwords here are throwaway test values.
const file = join(mkdtempSync(join(tmpdir(), 'arc-accounts-')), 'accounts.sqlite');
const auth = createAuth({ file, secret: 'test-only-secret-test-only-secret-000', baseURL: 'http://localhost', logger: { disabled: true } });
await migrate(auth);

const GOOD = 'correct horse battery staple';
const signIn = (email, password) => auth.api.signInEmail({ body: { email, password }, asResponse: true });
const sessionOf = async (res) => auth.api.getSession({ headers: new Headers({ cookie: res.headers.get('set-cookie').split(';')[0] }) });

test('there is no public sign-up', async () => {
  await assert.rejects(auth.api.signUpEmail({ body: { name: 'X', email: 'x@example.com', password: GOOD } }), /sign up is not enabled/i);
  assert.deepEqual(await listAccounts(auth), []);
});

test('an account is made with or without the admin privilege', async () => {
  const admin = await createAccount(auth, { email: 'Admin@Example.com', password: GOOD, admin: true });
  const plain = await createAccount(auth, { email: 'driver@example.com', password: GOOD, name: 'A Driver' });
  assert.equal(admin.email, 'admin@example.com');
  assert.deepEqual(admin.privileges, ['admin']);
  assert.deepEqual(plain.privileges, []);
  assert.equal(holds(admin, 'admin'), true);
  assert.equal(holds(plain, 'admin'), false);
  assert.deepEqual((await listAccounts(auth)).map((a) => a.email).sort(), ['admin@example.com', 'driver@example.com']);
});

test('a taken email or a short password is refused', async () => {
  await assert.rejects(createAccount(auth, { email: 'admin@example.com', password: GOOD }), /already exists/i);
  await assert.rejects(createAccount(auth, { email: 'short@example.com', password: 'short' }), /at least 8 characters/);
  await assert.rejects(setPassword(auth, 'admin@example.com', 'short'), /at least 8 characters/);
  await assert.rejects(setPassword(auth, 'nobody@example.com', GOOD), /no account/);
});

test('sign-in needs the right password, and the session names the account and its privileges', async () => {
  assert.equal((await signIn('admin@example.com', 'not the password')).status, 401);
  assert.equal((await signIn('nobody@example.com', GOOD)).status, 401);
  const res = await signIn('admin@example.com', GOOD);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie'), /HttpOnly/i);
  const account = accountOf(await sessionOf(res));
  assert.equal(account.email, 'admin@example.com');
  assert.deepEqual(account.privileges, ['admin']);
  assert.equal(accountOf(await auth.api.getSession({ headers: new Headers() })), null);
});

test('the password is stored hashed, never as typed', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const stored = new DatabaseSync(file).prepare('select password from account').all().map((r) => r.password);
  assert.equal(stored.length, 2);
  for (const p of stored) assert.ok(p && !p.includes(GOOD));
});

test('a new password replaces the old one and signs the account out everywhere', async () => {
  const before = await signIn('driver@example.com', GOOD);
  assert.ok(await sessionOf(before));
  await setPassword(auth, 'driver@example.com', 'a brand new passphrase');
  assert.equal(await sessionOf(before), null);
  assert.equal((await signIn('driver@example.com', GOOD)).status, 401);
  assert.equal((await signIn('driver@example.com', 'a brand new passphrase')).status, 200);
});

test('a role the club does not know grants nothing', () => {
  assert.deepEqual(privilegesOf('admin'), ['admin']);
  assert.deepEqual(privilegesOf('user'), []);
  assert.deepEqual(privilegesOf('user, admin'), ['admin']);
  assert.deepEqual(privilegesOf(null), []);
});

test('the admin gate lets in only an account that holds the admin privilege', () => {
  const admin = { privileges: ['admin'] };
  const plain = { privileges: [] };
  assert.deepEqual(gate({ account: admin }), { ok: true });
  assert.equal(gate({ account: plain }).status, 403);
  assert.equal(gate({ account: null }).status, 401);
  // An account without the privilege is refused even on the dev server's own machine.
  assert.equal(gate({ account: plain, dev: true, loopback: true }).status, 403);
});

test('with nobody signed in, only the dev server lets its own machine in', () => {
  assert.deepEqual(gate({ account: null, dev: true, loopback: true }), { ok: true, dev: true });
  assert.equal(gate({ account: null, dev: true, loopback: false }).status, 401);
  assert.equal(gate({ account: null, dev: false, loopback: true }).status, 401);
  assert.equal(isLoopback('127.0.0.1'), true);
  assert.equal(isLoopback('::1'), true);
  assert.equal(isLoopback('203.0.113.9'), false);
});

test('after sign-in a visitor is only ever sent to a path on this site', () => {
  assert.equal(safeReturnTo('/admin/track-selection?x=1'), '/admin/track-selection?x=1');
  for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'admin', '', null, undefined, '/a\nb']) {
    assert.equal(safeReturnTo(bad), '/profile');
  }
});

test('ten failed sign-ins from one address lock it out', () => {
  const ip = '203.0.113.77';
  for (let i = 0; i < 9; i++) recordLogin(ip, false);
  assert.equal(loginLocked(ip), false);
  recordLogin(ip, false);
  assert.equal(loginLocked(ip), true);
  assert.equal(loginLocked('203.0.113.78'), false);
});

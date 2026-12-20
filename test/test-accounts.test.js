// The dev server's test accounts, set by TEST_ variables (see .env.example).
import './helpers/accounts-env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuth, migrate, listAccounts, holds } from '../src/lib/server/account/auth.js';
import { ensureTestAccounts } from '../src/lib/server/account/test-accounts.js';

test('the test accounts are made once: an admin and a driver account, each linked to its driver, one password for both', async () => {
  const auth = createAuth({ file: join(mkdtempSync(join(tmpdir(), 'arc-test-accounts-')), 'accounts.sqlite'), secret: 'test-only-secret-test-only-secret-000', baseURL: 'http://localhost', logger: { disabled: true } });
  await migrate(auth);
  const settings = { adminEmail: 'admin@arc.test', adminDriverId: '37498', driverEmail: 'driver@arc.test', driverId: '74088', password: 'a throwaway test password' };
  const log = console.log; console.log = () => {};
  try {
    // Nothing is made without a password, or when the variables are not set at all.
    assert.deepEqual(await ensureTestAccounts(auth, { ...settings, password: undefined }), []);
    assert.deepEqual(await ensureTestAccounts(auth, null), []);
    assert.deepEqual(await ensureTestAccounts(auth, settings), ['admin@arc.test', 'driver@arc.test']);
    // Starting again makes nothing new.
    assert.deepEqual(await ensureTestAccounts(auth, settings), []);
  } finally { console.log = log; }
  const accounts = await listAccounts(auth);
  assert.deepEqual(accounts.map((a) => [a.email, a.driverId, holds(a, 'admin')]).sort(), [['admin@arc.test', 37498, true], ['driver@arc.test', 74088, false]]);
  for (const email of ['admin@arc.test', 'driver@arc.test']) assert.equal((await auth.api.signInEmail({ body: { email, password: settings.password }, asResponse: true })).status, 200);
});

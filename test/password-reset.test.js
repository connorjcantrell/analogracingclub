import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { accountByEmail, accountOf, createAccount, createAuth, migrate, requestReset, resetTokenValid } from '../src/lib/server/account/auth.js';
import { resetLimited } from '../src/lib/server/account/throttle.js';
import { parseFrom, resetMail, sendMail, API } from '../src/lib/server/mail/index.js';

// Its own accounts file in the temp folder, and a mailbox that is an array.
const file = join(mkdtempSync(join(tmpdir(), 'arc-reset-')), 'accounts.sqlite');
const sent = [];
const auth = createAuth({ file, secret: 'test-only-secret-test-only-secret-000', baseURL: 'http://localhost', logger: { disabled: true }, onResetLink: async (m) => { sent.push(m); } });
await migrate(auth);

const OLD = 'correct horse battery staple';
const NEW = 'a brand new password';
const signIn = (email, password) => auth.api.signInEmail({ body: { email, password }, asResponse: true });
const sessionOf = async (res) => auth.api.getSession({ headers: new Headers({ cookie: res.headers.get('set-cookie').split(';')[0] }) });
const tokenOf = (link) => decodeURIComponent(new URL(link).pathname.split('/').pop());

test('an account is found by its address, in any case', async () => {
  await createAccount(auth, { email: 'Driver@Example.com', password: OLD, name: 'Pat Driver' });
  assert.equal((await accountByEmail(auth, 'DRIVER@example.com')).email, 'driver@example.com');
  assert.equal(await accountByEmail(auth, 'nobody@example.com'), null);
});

test('a reset request mails a link on the site\'s origin; an unknown address gets no mail and no error', async () => {
  await requestReset(auth, ' Driver@Example.com ');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].email, 'driver@example.com');
  assert.equal(sent[0].name, 'Pat Driver');
  assert.equal(sent[0].hours, 1);
  assert.match(sent[0].link, /^http:\/\/localhost\/reset-password\/[A-Za-z0-9_-]+$/);
  assert.equal(await resetTokenValid(auth, tokenOf(sent[0].link)), true);
  await requestReset(auth, 'nobody@example.com');
  assert.equal(sent.length, 1);
  await assert.rejects(requestReset(auth, 'not an address'), (e) => e.statusCode === 400);
});

test('the link sets a new password once, and signs the account out everywhere', async () => {
  const before = await signIn('driver@example.com', OLD);
  assert.equal(before.status, 200);
  const token = tokenOf(sent[0].link);
  await assert.rejects(auth.api.resetPassword({ body: { newPassword: 'short', token } }), (e) => e.statusCode === 400 && /too short/i.test(e.body?.message ?? e.message));
  await auth.api.resetPassword({ body: { newPassword: NEW, token } });
  assert.equal((await signIn('driver@example.com', OLD)).status, 401);
  assert.equal((await signIn('driver@example.com', NEW)).status, 200);
  assert.equal(accountOf(await sessionOf(before)), null, 'the earlier session is revoked');
  assert.equal(await resetTokenValid(auth, token), false);
  await assert.rejects(auth.api.resetPassword({ body: { newPassword: NEW, token } }), (e) => e.body?.code === 'INVALID_TOKEN');
  assert.equal(await resetTokenValid(auth, 'made-up'), false);
  assert.equal(await resetTokenValid(auth, ''), false);
});

test('a link that cannot be delivered is an error to the caller, not a silent success', async () => {
  const failing = createAuth({ file: join(mkdtempSync(join(tmpdir(), 'arc-reset-')), 'a.sqlite'), secret: 'test-only-secret-test-only-secret-000', baseURL: 'http://localhost', logger: { disabled: true }, onResetLink: async () => { throw new Error('Email Sending: HTTP 429'); } });
  await migrate(failing);
  await createAccount(failing, { email: 'y@example.com', password: OLD });
  await assert.rejects(requestReset(failing, 'y@example.com'), /HTTP 429/);
});

test('without a way to send the link, a reset request fails and the password stands', async () => {
  const bare = createAuth({ file: join(mkdtempSync(join(tmpdir(), 'arc-reset-')), 'a.sqlite'), secret: 'test-only-secret-test-only-secret-000', baseURL: 'http://localhost', logger: { disabled: true } });
  await migrate(bare);
  await createAccount(bare, { email: 'x@example.com', password: OLD });
  await assert.rejects(requestReset(bare, 'x@example.com'), /not set up/);
  assert.equal((await bare.api.signInEmail({ body: { email: 'x@example.com', password: OLD }, asResponse: true })).status, 200);
});

test('one address may ask five times in a quarter hour', () => {
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) assert.equal(resetLimited('1.2.3.4', t0 + i), false);
  assert.equal(resetLimited('1.2.3.4', t0 + 5), true);
  assert.equal(resetLimited('5.6.7.8', t0 + 5), false, 'another address is not held back');
  assert.equal(resetLimited('1.2.3.4', t0 + 15 * 60 * 1000 + 1), false, 'the quarter hour has passed');
});

test('the sender address is read with or without a name', () => {
  assert.deepEqual(parseFrom('Analog Racing Club <noreply@example.com>'), { address: 'noreply@example.com', name: 'Analog Racing Club' });
  assert.deepEqual(parseFrom('"Analog Racing Club" <noreply@example.com>'), { address: 'noreply@example.com', name: 'Analog Racing Club' });
  assert.deepEqual(parseFrom('<noreply@example.com>'), { address: 'noreply@example.com' });
  assert.deepEqual(parseFrom(' noreply@example.com '), { address: 'noreply@example.com' });
});

test('the reset message carries the link in text and HTML, with the HTML escaped', () => {
  const m = resetMail({ name: 'Pat <Driver>', link: 'http://localhost/reset-password/abc?x=1&y=2', hours: 1 });
  assert.match(m.subject, /new password/i);
  assert.ok(m.text.includes('http://localhost/reset-password/abc?x=1&y=2'));
  assert.ok(m.text.includes('1 hour and once'));
  assert.ok(m.html.includes('href="http://localhost/reset-password/abc?x=1&amp;y=2"'));
  assert.ok(m.html.includes('Hi Pat &lt;Driver&gt;,'));
  assert.ok(!m.html.includes('<Driver>'));
  assert.match(resetMail({ name: null, link: 'http://x/', hours: 2 }).text, /^Hi,\n/);
  assert.ok(resetMail({ name: null, link: 'http://x/', hours: 2 }).text.includes('2 hours'));
});

test('a message goes to Cloudflare as one request, and a refusal is an error naming the code', async () => {
  const calls = [];
  const fakeFetch = (status, body) => async (url, init) => { calls.push({ url, init }); return { ok: status < 400, status, json: async () => body }; };
  const opts = { accountId: 'acct1', token: 'tok', from: 'Analog Racing Club <noreply@example.com>' };
  const result = await sendMail({ to: 'd@example.com', subject: 'S', text: 'T', html: '<p>T</p>' }, { ...opts, fetch: fakeFetch(200, { success: true, result: { message_id: 'm1', delivered: ['d@example.com'] } }) });
  assert.equal(result.message_id, 'm1');
  assert.equal(calls[0].url, `${API}/accounts/acct1/email/sending/send`);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), { from: { address: 'noreply@example.com', name: 'Analog Racing Club' }, to: ['d@example.com'], subject: 'S', text: 'T', html: '<p>T</p>' });
  await assert.rejects(
    sendMail({ to: 'd@example.com', subject: 'S', text: 'T' }, { ...opts, fetch: fakeFetch(403, { success: false, errors: [{ code: 10204, message: 'email.sending.error.email.sender_not_configured' }] }) }),
    /HTTP 403 \(10204: email\.sending\.error\.email\.sender_not_configured\)/,
  );
  await assert.rejects(sendMail({ to: 'd@example.com', subject: 'S', text: 'T' }, { ...opts, fetch: async () => ({ ok: false, status: 500, json: async () => { throw new Error('not json'); } }) }), /HTTP 500$/);
});

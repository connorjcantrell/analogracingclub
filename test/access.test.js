import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyAccessToken, accessIdentity } from '../src/lib/server/account/access.js';
import { gate } from '../src/lib/server/account/gate.js';

// Mint RS256 tokens with a local key pair and verify them against injected
// keys, so no Cloudflare round-trip is needed.
const TEAM = 'example.cloudflareaccess.com';
const AUD = 'aud-123';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);

function mint(claims = {}, header = {}) {
  const h = b64({ alg: 'RS256', kid: 'k1', ...header });
  const p = b64({ iss: `https://${TEAM}`, aud: [AUD], exp: now + 600, email: 'Me@Example.com', ...claims });
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
  return `${h}.${p}.${sig}`;
}

const opts = { keys, team: TEAM, aud: AUD };
const eventWith = (token) => ({ request: { headers: new Headers(token ? { 'cf-access-jwt-assertion': token } : {}) }, cookies: { get: () => undefined } });

test('accepts a well-formed token signed by a known key', async () => {
  const payload = await verifyAccessToken(mint(), opts);
  assert.equal(payload.email, 'Me@Example.com');
});

test('rejects tampering, wrong key, expiry, issuer and audience', async () => {
  const good = mint();
  const [h, , sig] = good.split('.');
  const forged = `${h}.${b64({ iss: `https://${TEAM}`, aud: [AUD], exp: now + 600, email: 'evil@example.com' })}.${sig}`;
  await assert.rejects(verifyAccessToken(forged, opts), /bad signature/);
  await assert.rejects(verifyAccessToken(mint({}, { kid: 'unknown' }), opts), /signing key not found/);
  await assert.rejects(verifyAccessToken(mint({}, { alg: 'HS256' }), opts), /unexpected alg/);
  await assert.rejects(verifyAccessToken(mint({ exp: now - 1 }), opts), /expired/);
  await assert.rejects(verifyAccessToken(mint({ nbf: now + 600 }), opts), /not yet valid/);
  await assert.rejects(verifyAccessToken(mint({ iss: 'https://other.cloudflareaccess.com' }), opts), /bad issuer/);
  await assert.rejects(verifyAccessToken(mint({ aud: ['someone-else'] }), opts), /bad audience/);
  await assert.rejects(verifyAccessToken(undefined, opts), /missing token/);
  await assert.rejects(verifyAccessToken('a.b', opts), /malformed/);
});

test('the identity is the token\'s email, lowercased, with its account looked up', async () => {
  const admin = { id: 'a1', email: 'me@example.com', privileges: ['admin'] };
  const lookup = async (email) => (email === 'me@example.com' ? admin : null);
  assert.deepEqual(await accessIdentity(eventWith(mint()), lookup, opts), { email: 'me@example.com', account: admin });
  assert.deepEqual(await accessIdentity(eventWith(mint({ email: 'other@example.com' })), lookup, opts), { email: 'other@example.com', account: null });
  const bad = await accessIdentity(eventWith(null), lookup, opts);
  assert.equal(bad.email, null);
  assert.match(bad.error, /missing token/);
  assert.match((await accessIdentity(eventWith(mint({ email: undefined })), lookup, opts)).error, /no email/);
});

test('behind Access, the gate goes by the identity\'s account alone', () => {
  const admin = { id: 'a1', email: 'me@example.com', privileges: ['admin'] };
  const driver = { id: 'd1', email: 'd@example.com', privileges: [] };
  assert.deepEqual(gate({ access: { email: 'me@example.com', account: admin } }), { ok: true, account: admin });
  // A signed-in admin session does not open the door when Access says no.
  assert.equal(gate({ account: admin, access: { email: null, error: 'missing token' } }).status, 403);
  assert.match(gate({ account: admin, access: { email: null, error: 'missing token' } }).error, /access denied: missing token/);
  assert.match(gate({ access: { email: 'd@example.com', account: driver } }).error, /does not hold the admin privilege/);
  assert.match(gate({ access: { email: 'new@example.com', account: null } }).error, /no account for new@example.com/);
  // Without Access the old rules stand.
  assert.deepEqual(gate({ account: admin }), { ok: true });
  assert.equal(gate({ account: null }).status, 401);
});

import crypto from 'node:crypto';
import { CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD } from '../config.js';

// Cloudflare Access in front of the admin area. Access challenges the visitor
// at the edge (GitHub, with its two-factor sign-in, through the Zero Trust
// identity provider) and forwards a signed RS256 JWT in
// `Cf-Access-Jwt-Assertion`. The token is verified here, signature against
// the team's keys plus audience, issuer and expiry, so a request that gets
// round the edge (the tunnel hit with a forged header, the port reached on
// the LAN) is still refused. Fails closed.
//
// The identity Access vouches for is an email address; the admin area opens
// when the account with that address holds the admin privilege (see
// gate.js). With CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD unset, Access plays
// no part and the admin area is gated by the account's own sign-in alone.

export const accessConfigured = () => Boolean(CF_ACCESS_TEAM_DOMAIN && CF_ACCESS_AUD);

const certsUrl = (team) => `https://${team}/cdn-cgi/access/certs`;

let jwksCache = { keys: null, fetchedAt: 0 };
const JWKS_TTL_MS = 60 * 60 * 1000;

async function getKeys() {
  const now = Date.now();
  if (jwksCache.keys && now - jwksCache.fetchedAt < JWKS_TTL_MS) return jwksCache.keys;
  const res = await fetch(certsUrl(CF_ACCESS_TEAM_DOMAIN), { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
  const { keys } = await res.json();
  jwksCache = { keys, fetchedAt: now };
  return keys;
}

const decodeSegment = (seg) => JSON.parse(Buffer.from(seg, 'base64url').toString('utf8'));

/**
 * Verify an Access token. Resolves to the payload on success; throws on any
 * failure (the caller denies). `opts` lets tests inject keys, team and
 * audience instead of reaching Cloudflare.
 */
export async function verifyAccessToken(token, opts = {}) {
  const team = opts.team ?? CF_ACCESS_TEAM_DOMAIN;
  const aud = opts.aud ?? CF_ACCESS_AUD;
  if (!token) throw new Error('missing token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeSegment(headerB64);
  const payload = decodeSegment(payloadB64);
  if (header.alg !== 'RS256') throw new Error('unexpected alg');

  const keys = opts.keys ?? (await getKeys());
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('signing key not found');
  const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${headerB64}.${payloadB64}`), pubKey, Buffer.from(sigB64, 'base64url'));
  if (!ok) throw new Error('bad signature');

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) throw new Error('token expired');
  if (payload.nbf && payload.nbf > now) throw new Error('token not yet valid');
  if (payload.iss !== `https://${team}`) throw new Error('bad issuer');
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) throw new Error('bad audience');
  return payload;
}

/** The Access token Cloudflare attached to this request, if any. */
export const accessTokenFrom = (event) =>
  event.request.headers.get('cf-access-jwt-assertion') || event.cookies.get('CF_Authorization') || null;

/**
 * Who Access says is visiting, and their account: `{ email, account }`, or
 * `{ email: null, account: null, error }` when the token is missing or bad.
 * `lookup(email)` finds the account with that address (null without one).
 */
export async function accessIdentity(event, lookup, opts = {}) {
  try {
    const payload = await verifyAccessToken(accessTokenFrom(event), opts);
    const email = String(payload.email ?? '').trim().toLowerCase();
    if (!email) throw new Error('token names no email');
    return { email, account: await lookup(email) };
  } catch (e) {
    return { email: null, account: null, error: e.message };
  }
}

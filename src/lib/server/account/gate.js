import { holds } from './auth.js';

export const isLoopback = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

/**
 * Decide a request for the admin area (/admin and /api/admin/*).
 *
 * With Cloudflare Access in front (see ./access.js), `access` is who Access
 * vouches for: `{ email, account }`, or `{ email: null, error }` for a missing
 * or bad token. The request is let in only when that identity's account
 * holds the admin privilege; the account's own session plays no part, so the
 * admin area always needs the edge's sign-in (GitHub, with its two factors).
 * The decision then carries that `account`, for the page to show who is in.
 *
 * Without Access, an account that holds the admin privilege gets in; any
 * other account is refused. With nobody signed in, the dev server lets its
 * own machine in, so the admin area can be worked on before any account
 * exists. The built server never does.
 */
export function gate({ account = null, dev = false, loopback = false, access = undefined } = {}) {
  if (access) {
    if (!access.email) return { ok: false, status: 403, error: `access denied: ${access.error ?? 'no Access token'}` };
    if (holds(access.account, 'admin')) return { ok: true, account: access.account };
    if (access.account) return { ok: false, status: 403, error: `the account for ${access.email} does not hold the admin privilege` };
    return { ok: false, status: 403, error: `no account for ${access.email}: the admin's account must use the address Access signs in with` };
  }
  if (holds(account, 'admin')) return { ok: true };
  if (account) return { ok: false, status: 403, error: 'this account does not hold the admin privilege' };
  if (dev && loopback) return { ok: true, dev: true };
  return { ok: false, status: 401, error: 'sign-in required' };
}

/** Where to send someone after sign-in: a path on this site, never another site. Their profile by default. */
export function safeReturnTo(value, fallback = '/profile') {
  const path = typeof value === 'string' ? value : '';
  if (!path.startsWith('/') || path.startsWith('//') || /[\\\r\n\t]/.test(path)) return fallback;
  return path;
}

import { holds } from './auth.js';

export const isLoopback = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

/**
 * Decide a request for the admin area (/admin and /api/admin/*). An account
 * that holds the admin privilege gets in; any other account is refused. With
 * nobody signed in, the dev server lets its own machine in, so the admin area
 * can be worked on before any account exists. The built server never does.
 */
export function gate({ account = null, dev = false, loopback = false } = {}) {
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

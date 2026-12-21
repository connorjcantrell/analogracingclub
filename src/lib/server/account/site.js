import { getRequestEvent } from '$app/server';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { accountOf, createAuth, migrate } from './auth.js';
import { DEMO, demoAuthOptions, seedDemoAccounts } from '../demo/index.js';
import { AUTH_SECRET, TEST_ACCOUNTS } from '../config.js';
import { ensureTestAccounts } from './test-accounts.js';
import { mailConfigured, sendResetLink } from '../mail/index.js';

// The site's own Better Auth instance. It is made on first use, so building
// the site never opens the accounts file, and it carries Better Auth's
// SvelteKit cookie plugin, which lets a form action set the session cookie.
// In demo mode (see ../demo) the accounts file is in memory and starts with
// the two placeholder accounts.
let auth;
let ready;

export const siteAuth = () => (auth ??= createAuth({
  plugins: [sveltekitCookies(getRequestEvent)],
  // Password-reset links go out by email when the sender is configured (see ../mail).
  onResetLink: mailConfigured() ? sendResetLink : null,
  ...(AUTH_SECRET ? { secret: AUTH_SECRET } : {}),
  ...(DEMO ? demoAuthOptions() : {}),
}));

/** Resolves once the accounts file has its tables. */
export const accountsReady = () => (ready ??= migrate(siteAuth()).then(() => (DEMO ? seedDemoAccounts(siteAuth()) : ensureTestAccounts(siteAuth(), TEST_ACCOUNTS))));

/** The account signed in on this request, or null. */
export async function accountFrom(event) {
  await accountsReady();
  return accountOf(await siteAuth().api.getSession({ headers: event.request.headers }));
}

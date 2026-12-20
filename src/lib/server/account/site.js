import { getRequestEvent } from '$app/server';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { accountOf, createAuth, migrate } from './auth.js';

// The site's own Better Auth instance. It is made on first use, so building
// the site never opens the accounts file, and it carries Better Auth's
// SvelteKit cookie plugin, which lets a form action set the session cookie.
let auth;
let ready;

export const siteAuth = () => (auth ??= createAuth({ plugins: [sveltekitCookies(getRequestEvent)] }));

/** Resolves once the accounts file has its tables. */
export const accountsReady = () => (ready ??= migrate(siteAuth()));

/** The account signed in on this request, or null. */
export async function accountFrom(event) {
  await accountsReady();
  return accountOf(await siteAuth().api.getSession({ headers: event.request.headers }));
}

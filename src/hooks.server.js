import { redirect, json, text } from '@sveltejs/kit';
import { building, dev } from '$app/environment';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { accountFrom, siteAuth } from '$lib/server/account/site.js';
import { gate, isLoopback } from '$lib/server/account/gate.js';
import { accessConfigured, accessIdentity } from '$lib/server/account/access.js';
import { accountByEmail } from '$lib/server/account/auth.js';
import { loadPointsFormats } from '$lib/server/points/index.js';
import { loadConcepts } from '$lib/server/concepts/index.js';
import { loadCatalog } from '$lib/server/catalog/index.js';
import { DEMO, useDemoStores, seedDemoClub, seedIfEmpty } from '$lib/server/demo/index.js';
import { TEST_SEED } from '$lib/server/config.js';
import { accountsReady } from '$lib/server/account/site.js';
import { startVideoPoller } from '$lib/server/videos/poller.js';
import { startDiscordEventsPoller } from '$lib/server/discord/poller.js';

// The old static site lived at /standings.html and friends; links in the
// wild (and Discord) still point there. The stake page was /drivers.
const LEGACY = { '/index.html': '/', '/standings.html': '/standings', '/results.html': '/results', '/drivers.html': '/stake', '/drivers': '/stake', '/about.html': '/about' };

// The repo's points formats and concept graph are loaded into the graph once
// per start (see $lib/server/points and $lib/server/concepts). A failed load
// is tried again on the next request, so the app can come up before Fluree
// does. The concept graph only feeds tooltips and summaries: if its file will
// not load, the site carries on with the concepts already stored.
// Better Auth's session cookie, with its secure prefix on https.
const SESSION_COOKIE = /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/;

// Demo mode (`npm run demo`, see $lib/server/demo) runs the site on data held
// in memory, with two placeholder accounts. It is for the dev server only: the
// built server refuses to start with it, so those accounts cannot exist on
// the deployed site.
if (DEMO && !dev && !building) throw new Error('ARC_DEMO=1 is for the dev server only (npm run demo). Unset it to start the built site.');

let loaded = null;
const load = async () => {
  if (DEMO) useDemoStores();
  await loadPointsFormats();
  await loadConcepts().catch((e) => console.error(`concept graph not loaded: ${e.message}`));
  await loadCatalog().catch((e) => console.error(`car and track catalogs not loaded: ${e.message}`));
  if (DEMO) await seedDemoClub();
  // A test stack can ask for the test set too (TEST_SEED=1 in .env.test): once, into an empty graph.
  else if (TEST_SEED) await seedIfEmpty();
  // The followed YouTube channels are read in the background from here on (see $lib/server/videos).
  // The demo holds no channels, so it never asks YouTube. The Discord server's
  // scheduled events are read the same way (see $lib/server/discord), when a bot is configured.
  if (!DEMO) { startVideoPoller(); startDiscordEventsPoller(); }
};
const ready = () => (loaded ??= load().catch((e) => { loaded = null; throw e; }));

/** @type {import('@sveltejs/kit').Handle} */
export async function handle({ event, resolve }) {
  const path = event.url.pathname.replace(/\/+$/, '') || '/';
  if (LEGACY[path]) redirect(301, `${LEGACY[path]}${event.url.search}`);
  if (building) return resolve(event);

  // In demo mode the placeholder accounts are made before anyone can sign in.
  if (DEMO) await accountsReady();

  // Who is signed in. The accounts file is only asked when the request
  // carries a session cookie, or is for the admin area.
  const adminPage = path === '/admin' || path.startsWith('/admin/');
  const adminApi = path.startsWith('/api/admin/');
  const carriesSession = SESSION_COOKIE.test(event.request.headers.get('cookie') ?? '');
  event.locals.account = carriesSession || adminPage || adminApi ? await accountFrom(event) : null;

  // Everything under /admin and /api/admin needs an account that holds the
  // admin privilege (see $lib/server/account/gate.js). Sign-in itself lives
  // at /login, outside the gate.
  if (adminPage || adminApi) {
    const account = event.locals.account;
    // Behind Cloudflare Access the edge's sign-in decides who is here (see $lib/server/account/access.js).
    const access = accessConfigured() ? await accessIdentity(event, (email) => accountByEmail(siteAuth(), email)) : undefined;
    // The demo is there to show what each kind of account sees, so it keeps the admin area closed to visitors.
    const decision = gate({ account, dev: dev && !DEMO, loopback: isLoopback(event.getClientAddress()), access });
    event.locals.admin = decision;
    if (decision.ok && decision.account) event.locals.account = decision.account;
    if (!decision.ok) {
      if (adminApi) return json({ error: decision.error }, { status: decision.status });
      if (decision.status === 401) redirect(303, `/login?returnTo=${encodeURIComponent(event.url.pathname + event.url.search)}`);
      return text(decision.error, { status: decision.status });
    }
  }

  // Sign-in and static pages do not need the graph; everything else does.
  if (path !== '/login' && path !== '/logout' && !path.startsWith('/api/auth')) await ready();

  // Better Auth answers its own routes under /api/auth; everything else resolves as usual.
  return svelteKitHandler({ event, resolve, auth: siteAuth(), building });
}

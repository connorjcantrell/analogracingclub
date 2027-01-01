import { ogNameFor, OG_WIDTH, OG_HEIGHT } from '$lib/server/og.js';
import { glossary } from '$lib/server/api/queries.js';
import { UI_CONCEPTS } from '$lib/concepts.js';
import { holds } from '$lib/server/account/auth.js';

// Link-preview (Open Graph) data for every page, served resized to 1200×630
// from /og/<name>.jpg. Absolute URLs, as the crawlers require. Event photos are
// not on the new stack yet, so the preview is the logo until they are.
export async function load({ url, locals }) {
  const account = locals.account ?? null;
  return {
    // Who is signed in, as the header needs it: nothing personal beyond a name.
    account: account ? { name: account.name, admin: holds(account, 'admin'), driverId: account.driverId } : null,
    // The summaries of the terms the pages explain, from the concept graph.
    // Sign-in must work while the graph is down, so a failed read shows no summaries.
    terms: await glossary(UI_CONCEPTS).catch(() => ({})),
    og: {
      image: `${url.origin}/og/${ogNameFor(null)}`,
      width: OG_WIDTH, height: OG_HEIGHT,
      imageAlt: 'Analog Racing Club',
      url: `${url.origin}${url.pathname}`,
      siteName: 'Analog Racing Club',
      description: 'An iRacing community built around analog cars (no TC, ESC, or ABS). Stock cars, vintage GT and formula, Australian Supercars.',
    },
  };
}

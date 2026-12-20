import { pollsFor, now } from '$lib/server/poll/index.js';

// Every poll as whoever is looking may see it (see pollsFor).
export async function load({ locals }) {
  const account = locals.account ?? null;
  return {
    polls: await pollsFor({ account }),
    signedIn: Boolean(account), linked: account?.driverId != null,
    now: now().toISOString(),
  };
}

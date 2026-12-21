import { json } from '@sveltejs/kit';
import { pollsFor } from '$lib/server/poll/index.js';

// Every poll, newest first, as whoever is asking may see it: the tally as it
// stands once a poll has opened, the result once it has closed and, for a
// signed-in driver, what they hold and have placed.
export async function GET({ locals }) {
  return json(await pollsFor({ account: locals.account ?? null }));
}

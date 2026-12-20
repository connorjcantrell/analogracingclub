import { redirect } from '@sveltejs/kit';
import { pollsFor } from '$lib/server/poll/index.js';

// There is no page that lists polls: a running poll is shown at the top of the
// home page, and every poll has a page of its own (/polls/<slug>). This
// address goes to the poll that is open when there is exactly one, and
// otherwise home.
export async function GET({ locals }) {
  const open = (await pollsFor({ account: locals.account ?? null })).filter((p) => p.status === 'open');
  redirect(303, open.length === 1 ? `/polls/${open[0].slug}` : '/');
}

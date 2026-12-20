import { error } from '@sveltejs/kit';
import { pollsFor, now } from '$lib/server/poll/index.js';

// One poll on a page of its own, with an address that can be shared:
// /polls/<slug>. It is shown as whoever is looking may see it (see pollsFor).
// Schedule polls held together are shown side by side, so a poll brings the
// others of its group with it.
export async function load({ locals, params }) {
  const account = locals.account ?? null;
  const all = await pollsFor({ account });
  const poll = all.find((p) => p.slug === params.slug);
  if (!poll) error(404, 'No such poll');
  return {
    poll: { slug: poll.slug, name: poll.name },
    polls: all.filter((p) => p.slug === poll.slug || (poll.group && p.group === poll.group)),
    signedIn: Boolean(account), linked: account?.driverId != null,
    now: now().toISOString(),
  };
}

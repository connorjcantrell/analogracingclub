import { error } from '@sveltejs/kit';
import { pollsFor, now } from '$lib/server/poll/index.js';
import { optionPictures, nameKey } from '$lib/server/catalog/index.js';

// One poll on a page of its own, with an address that can be shared:
// /polls/<slug>. It is shown as whoever is looking may see it (see pollsFor).
// Schedule polls held together are shown side by side, so a poll brings the
// others of its group with it.
//
// While a poll is open the page asks for this again every few seconds
// (invalidate('arc:poll')), which is how the tally on it stays live. Each
// option comes with a picture where the catalogs have one for its name.
export async function load({ locals, params, depends }) {
  depends('arc:poll');
  const account = locals.account ?? null;
  const all = await pollsFor({ account });
  const poll = all.find((p) => p.slug === params.slug);
  if (!poll) error(404, 'No such poll');
  // The page works without pictures, so the catalogs failing to read is not its failure.
  const pictures = await optionPictures().catch(() => new Map());
  const pictured = (p) => ({ ...p, options: p.options.map((o) => ({ ...o, image: pictures.get(nameKey(o.label)) ?? null })) });
  return {
    poll: { slug: poll.slug, name: poll.name },
    polls: all.filter((p) => p.slug === poll.slug || (poll.group && p.group === poll.group)).map(pictured),
    signedIn: Boolean(account), linked: account?.driverId != null,
    now: now().toISOString(),
  };
}

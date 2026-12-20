import { latestResult, cleanestOf, championship, stakeTop, mediaStrip, TOP } from '$lib/server/home.js';

// The homepage: the latest race's top five, the championship's top five and
// the stake's top five, each linking to its full page.
export async function load() {
  const [latest, champ, stake, media] = await Promise.all([latestResult(), championship(), stakeTop(), mediaStrip()]);
  return { latest, cleanest: latest ? cleanestOf(latest.sub) : null, championship: champ, stake, media, top: TOP };
}

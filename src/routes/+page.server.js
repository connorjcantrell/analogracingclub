import { latestResult, championship, stakeTop, mediaStrip, cleanDriving, TOP } from '$lib/server/home.js';

// The homepage: the club's incidents per corner race by race with its
// cleanest drivers beneath, then the latest race's top five, the
// championship's top five and the stake's top five, each linking to its full
// page, then the newest race photos and videos.
export async function load({ locals }) {
  const [latest, champ, stake, media, clean] = await Promise.all([
    latestResult(locals.db),
    championship(locals.db),
    stakeTop(locals.db),
    mediaStrip(locals.db),
    cleanDriving(locals.db),
  ]);
  return {
    latest, championship: champ, stake, media, top: TOP,
    clubRate: clean.rates, cleanestDrivers: clean.cleanest,
  };
}

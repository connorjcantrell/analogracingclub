import { redirect } from '@sveltejs/kit';
import { holds } from '$lib/server/account/auth.js';
import { listDrivers } from '$lib/server/api/queries.js';
import { listSeasons, publicSeason } from '$lib/server/season.js';
import { pickStakeSeason } from '$lib/server/home.js';
import { driverProfile } from '$lib/server/profile/index.js';
import { pollsFor } from '$lib/server/poll/index.js';

// The profile: the page a signed-in account opens from the profile icon. It
// shows the account, the way into the admin page for an admin and, for an
// account linked to a driver, that driver's ranks, stake and record in a
// season: ?season=, else the one the stake page would pick, else the most
// recent one the driver raced in.
export async function load({ locals, url }) {
  const account = locals.account;
  if (!account) redirect(303, '/login?returnTo=%2Fprofile');
  const me = { name: account.name, email: account.email, admin: holds(account, 'admin'), driverId: account.driverId };
  if (account.driverId == null) return { me, driver: null, seasons: [], season: null, view: null, polls: [] };

  const [drivers, seasons] = await Promise.all([listDrivers(), listSeasons()]);
  const driver = drivers.find((d) => d.custId === account.driverId) ?? { custId: account.driverId, displayName: null };
  const asked = seasons.find((s) => s.slug === url.searchParams.get('season')) ?? null;
  let pick = asked ?? pickStakeSeason(seasons);
  let view = pick ? await driverProfile({ custId: account.driverId, seasonSlug: pick.slug }) : null;
  // With no season asked for, a driver who has not raced in the current one
  // is shown the most recent season they did race in.
  if (!asked && view && !view.profile) {
    for (const s of seasons) {
      if (s.slug === pick.slug) continue;
      const other = await driverProfile({ custId: account.driverId, seasonSlug: s.slug });
      if (other.profile) { pick = s; view = other; break; }
    }
  }
  // The polls open now, with the stake points this driver holds in each.
  const polls = (await pollsFor({ account })).filter((p) => p.status === 'open')
    .map((p) => ({ slug: p.slug, name: p.name, closesAt: p.closesAt, points: p.mine?.points ?? 0, placed: p.mine?.placed ?? 0 }));
  return { me, driver, seasons: seasons.map(publicSeason), season: pick ? publicSeason(pick) : null, view, polls };
}

import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { roster } from '$lib/server/account/roster.js';
import { INVITATION_DAYS } from '$lib/server/account/invitations.js';
import { listDrivers } from '$lib/server/api/queries.js';
import { loadLinks } from '$lib/server/discord/roles.js';
import { dmConfigured } from '$lib/server/discord/dm.js';

export async function load({ locals }) {
  await accountsReady();
  const [list, links] = await Promise.all([roster(siteAuth(), await listDrivers()), loadLinks()]);
  // Who each driver is on Discord, as the admin has linked them: custId → Discord user id.
  return { ...list, discord: Object.fromEntries(links), me: locals.account?.id ?? null, days: INVITATION_DAYS, dmReady: dmConfigured() };
}

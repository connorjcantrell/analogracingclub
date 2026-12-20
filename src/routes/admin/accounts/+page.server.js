import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { roster } from '$lib/server/account/roster.js';
import { INVITATION_DAYS } from '$lib/server/account/invitations.js';
import { listDrivers } from '$lib/server/api/queries.js';

export async function load({ locals }) {
  await accountsReady();
  return { ...(await roster(siteAuth(), await listDrivers())), me: locals.account?.id ?? null, days: INVITATION_DAYS };
}

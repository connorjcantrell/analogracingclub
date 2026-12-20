import { json } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { roster } from '$lib/server/account/roster.js';
import { listDrivers } from '$lib/server/api/queries.js';

// Every driver with their account or invitation, and the accounts linked to no driver.
export async function GET() {
  await accountsReady();
  return json(await roster(siteAuth(), await listDrivers()));
}

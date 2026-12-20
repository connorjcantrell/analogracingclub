import { json } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { createInvitation, INVITATION_DAYS } from '$lib/server/account/invitations.js';
import { listDrivers } from '$lib/server/api/queries.js';

// POST { driverId }: invite a driver in the driver registry. The reply carries
// the link, which is shown this once: only its hash is kept.
export async function POST({ request, url }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  const driver = (await listDrivers()).find((d) => d.custId === Number(body.driverId));
  if (!driver) return json({ error: 'that driver is not in the driver registry' }, { status: 404 });
  await accountsReady();
  try {
    const inv = await createInvitation(siteAuth(), { driverId: driver.custId });
    return json({ ok: true, id: inv.id, driverId: inv.driverId, displayName: driver.displayName, expiresAt: inv.expiresAt, days: INVITATION_DAYS, link: `${url.origin}/join/${inv.token}` });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

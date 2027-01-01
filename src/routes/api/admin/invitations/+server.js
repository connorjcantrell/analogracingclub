import { json } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { createInvitation, INVITATION_DAYS } from '$lib/server/account/invitations.js';
import { listDrivers } from '$lib/server/api/queries.js';
import { loadLinks } from '$lib/server/discord/links.js';
import { dmConfigured } from '$lib/server/discord/dm.js';
import { inviteOnDiscord } from '$lib/server/discord/invite.js';

// POST { driverId }: invite a driver in the driver registry. The reply carries
// the link, which is shown this once: only its hash is kept.
// With `discord: true` the bot also sends the link to the driver's linked
// Discord member; the reply's `dm` says whether it got through.
export async function POST({ request, url }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  const driver = (await listDrivers()).find((d) => d.custId === Number(body.driverId));
  if (!driver) return json({ error: 'that driver is not in the driver registry' }, { status: 404 });
  await accountsReady();
  try {
    if (body.discord) {
      if (!dmConfigured()) return json({ error: 'DISCORD_BOT_TOKEN is not set' }, { status: 503 });
      const r = await inviteOnDiscord(siteAuth(), { driver, links: await loadLinks(), origin: url.origin });
      return json({ ok: true, id: r.invitation.id, driverId: driver.custId, displayName: driver.displayName, expiresAt: r.invitation.expiresAt, days: INVITATION_DAYS, link: r.link, dm: r.dm });
    }
    const inv = await createInvitation(siteAuth(), { driverId: driver.custId });
    return json({ ok: true, id: inv.id, driverId: inv.driverId, displayName: driver.displayName, expiresAt: inv.expiresAt, days: INVITATION_DAYS, link: `${url.origin}/join/${inv.token}` });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

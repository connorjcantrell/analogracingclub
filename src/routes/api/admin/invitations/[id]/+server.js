import { json } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { revokeInvitation } from '$lib/server/account/invitations.js';

// DELETE: withdraw an invitation that has not been used. Its link stops working.
export async function DELETE({ params }) {
  await accountsReady();
  return revokeInvitation(siteAuth(), params.id) ? json({ ok: true }) : json({ error: 'no open invitation with that id' }, { status: 404 });
}

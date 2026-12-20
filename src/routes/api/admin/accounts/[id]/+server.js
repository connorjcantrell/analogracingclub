import { json } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { linkDriver, removeAccount } from '$lib/server/account/auth.js';

// PATCH { driverId }: link the account to a driver, or with null unlink it.
export async function PATCH({ params, request }) {
  const body = await request.json().catch(() => null);
  if (!body || !('driverId' in body)) return json({ error: 'say which driver: { "driverId": <iRacing customer id> } or null' }, { status: 400 });
  await accountsReady();
  try {
    const account = await linkDriver(siteAuth(), params.id, body.driverId);
    return json({ ok: true, id: account.id, driverId: account.driverId });
  } catch (e) {
    return json({ error: e.message }, { status: e.message === 'no such account' ? 404 : 400 });
  }
}

// DELETE: remove the account and sign it out everywhere. An admin cannot
// remove the account they are signed in with.
export async function DELETE({ params, locals }) {
  if (locals.account?.id === params.id) return json({ error: 'this is the account you are signed in with' }, { status: 400 });
  await accountsReady();
  try {
    const account = await removeAccount(siteAuth(), params.id);
    return json({ ok: true, removed: account.email });
  } catch (e) {
    return json({ error: e.message }, { status: 404 });
  }
}

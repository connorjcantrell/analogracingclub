// The roster the admin works from: every driver in the driver registry with
// their account or their invitation, and the accounts linked to no driver.
// Email addresses appear here and nowhere else on the site.
import { listAccounts } from './auth.js';
import { listInvitations } from './invitations.js';

/** Pure: put drivers, accounts and invitations side by side. */
export function rosterOf({ drivers, accounts, invitations }) {
  const accountOf = new Map(accounts.filter((a) => a.driverId != null).map((a) => [a.driverId, a]));
  // The newest invitation per driver that has not been used.
  const invitationOf = new Map();
  for (const inv of invitations) if (inv.status !== 'used' && !invitationOf.has(inv.driverId)) invitationOf.set(inv.driverId, inv);
  const brief = (a) => (a ? { id: a.id, email: a.email, admin: a.privileges.includes('admin') } : null);
  return {
    drivers: drivers.map((d) => {
      const account = accountOf.get(d.custId) ?? null;
      const inv = account ? null : invitationOf.get(d.custId) ?? null;
      return { custId: d.custId, displayName: d.displayName, account: brief(account), invitation: inv ? { id: inv.id, status: inv.status, expiresAt: inv.expiresAt } : null };
    }),
    unlinked: accounts.filter((a) => a.driverId == null).map(brief),
  };
}

export async function roster(auth, drivers, now = new Date()) {
  return rosterOf({ drivers, accounts: await listAccounts(auth), invitations: listInvitations(auth, now) });
}

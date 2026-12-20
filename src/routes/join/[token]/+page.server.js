import { fail, redirect } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { acceptInvitation, findInvitation } from '$lib/server/account/invitations.js';
import { clientIp, loginLocked, recordLogin } from '$lib/server/account/throttle.js';
import { listDrivers } from '$lib/server/api/queries.js';
import { driverName } from '$lib/format.js';

// The page an invitation's link opens. The driver chooses their own email
// address and password here; the account that results is linked to them and
// they are signed in. A link that is unknown, used or expired says so and
// offers nothing else.
async function invited(token) {
  await accountsReady();
  const invitation = findInvitation(siteAuth(), token);
  if (!invitation) return null;
  const driver = (await listDrivers()).find((d) => d.custId === invitation.driverId);
  return { ...invitation, displayName: driver?.displayName ?? null };
}

export async function load({ params, locals }) {
  const invitation = await invited(params.token);
  return {
    valid: Boolean(invitation), displayName: invitation?.displayName ?? null, expiresAt: invitation?.expiresAt ?? null,
    // Someone already signed in is told so, rather than making a second account by accident.
    signedInAs: locals.account?.email ?? null,
  };
}

export const actions = {
  default: async (event) => {
    // The same throttle as sign-in: a link's token is a secret, and guesses at one are counted.
    const ip = clientIp(event);
    if (loginLocked(ip)) return fail(429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const invitation = await invited(event.params.token);
    if (!invitation) { recordLogin(ip, false); return fail(400, { error: 'This invitation link is not valid any more. Ask the admin for a new one.' }); }
    const form = await event.request.formData();
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    if (password !== String(form.get('again') ?? '')) return fail(400, { error: 'The two passwords do not match.', email });
    try {
      await acceptInvitation(siteAuth(), event.params.token, { email, password, name: driverName(invitation.displayName) || null });
    } catch (e) {
      const text = e.message ?? 'The account could not be made.';
      return fail(400, { error: text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.'), email });
    }
    // The account exists from here on. Sign them in; if that fails for any reason they can sign in themselves.
    try {
      await siteAuth().api.signInEmail({ body: { email, password }, headers: event.request.headers });
    } catch {
      redirect(303, '/login?returnTo=%2Fprofile');
    }
    redirect(303, '/profile');
  },
};

import { fail } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { requestReset } from '$lib/server/account/auth.js';
import { clientIp, resetLimited } from '$lib/server/account/throttle.js';
import { mailConfigured } from '$lib/server/mail/index.js';

// A forgotten password. The account's address gets an email with a link to
// /reset-password/<token>; the answer is the same whether or not an account
// exists for the address, so the form gives nothing away. Without a mail
// sender configured (see $lib/server/mail) the page says so instead.
export function load() {
  return { mail: mailConfigured() };
}

export const actions = {
  default: async (event) => {
    if (!mailConfigured()) return fail(503, { error: 'Password resets by email are not set up on this site yet. Ask the admin to set a new password for you.' });
    const ip = clientIp(event);
    if (resetLimited(ip)) return fail(429, { error: 'Too many requests from your address. Try again in 15 minutes.' });
    const form = await event.request.formData();
    const email = String(form.get('email') ?? '').trim();
    await accountsReady();
    try {
      await requestReset(siteAuth(), email, event.request.headers);
    } catch (e) {
      // A 4xx is a malformed address; anything else means the email did not go out.
      if (e?.statusCode >= 400 && e?.statusCode < 500) return fail(400, { error: 'Enter a valid email address.', email });
      console.error('[account] reset email failed:', e.message ?? e);
      return fail(502, { error: 'The email could not be sent just now. Try again in a little while.', email });
    }
    return { sent: email };
  },
};

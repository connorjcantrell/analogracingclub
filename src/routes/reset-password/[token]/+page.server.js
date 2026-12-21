import { fail, redirect } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';
import { resetTokenValid } from '$lib/server/account/auth.js';
import { clientIp, loginLocked, recordLogin } from '$lib/server/account/throttle.js';

// The page a password-reset email's link opens. A new password, typed twice,
// replaces the old one and signs the account out everywhere else; the link
// then stops working. A link that is unknown, used or past its hour says so.
export async function load({ params }) {
  await accountsReady();
  return { valid: await resetTokenValid(siteAuth(), params.token) };
}

const INVALID = 'This link is not valid any more. Ask for a new one.';

export const actions = {
  default: async (event) => {
    // The same throttle as sign-in: a link's token is a secret, and guesses at one are counted.
    const ip = clientIp(event);
    if (loginLocked(ip)) return fail(429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const form = await event.request.formData();
    const password = String(form.get('password') ?? '');
    if (password !== String(form.get('again') ?? '')) return fail(400, { error: 'The two passwords do not match.' });
    await accountsReady();
    try {
      await siteAuth().api.resetPassword({ body: { newPassword: password, token: event.params.token } });
    } catch (e) {
      if (!(e?.statusCode >= 400 && e?.statusCode < 500)) throw e;
      const code = e?.body?.code ?? '';
      if (code === 'INVALID_TOKEN' || code === 'USER_NOT_FOUND') { recordLogin(ip, false); return fail(400, { error: INVALID, gone: true }); }
      const text = e?.body?.message ?? 'The password could not be changed.';
      return fail(400, { error: text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.') });
    }
    recordLogin(ip, true);
    redirect(303, '/login?reset=1');
  },
};

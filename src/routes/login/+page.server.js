import { fail, redirect } from '@sveltejs/kit';
import { accountFrom, accountsReady, siteAuth } from '$lib/server/account/site.js';
import { safeReturnTo } from '$lib/server/account/gate.js';
import { clientIp, loginLocked, recordLogin } from '$lib/server/account/throttle.js';
import { demoSignIns } from '$lib/server/demo/index.js';

// Sign-in for every account: an email address and a password. Someone already
// signed in is sent straight on.
export async function load(event) {
  const returnTo = safeReturnTo(event.url.searchParams.get('returnTo'));
  if (event.locals.account ?? await accountFrom(event)) redirect(303, returnTo);
  // In demo mode the page lists the placeholder sign-ins (null otherwise).
  // `reset` says the visitor has just chosen a new password (see /reset-password).
  return { returnTo, demo: demoSignIns(), reset: event.url.searchParams.get('reset') === '1' };
}

export const actions = {
  default: async (event) => {
    const ip = clientIp(event);
    if (loginLocked(ip)) return fail(429, { error: 'locked' });
    const form = await event.request.formData();
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    await accountsReady();
    try {
      // Better Auth checks the password and, through its SvelteKit cookie
      // plugin, sets the session cookie on this response.
      await siteAuth().api.signInEmail({ body: { email, password }, headers: event.request.headers });
    } catch (e) {
      // A refusal (wrong email or password, a malformed address) is a 4xx from
      // Better Auth. Anything else is a real fault and should surface as one.
      if (!(e?.statusCode >= 400 && e?.statusCode < 500)) throw e;
      recordLogin(ip, false);
      return fail(401, { error: 'wrong', email });
    }
    recordLogin(ip, true);
    redirect(303, safeReturnTo(form.get('returnTo')));
  },
};

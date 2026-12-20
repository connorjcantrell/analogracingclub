import { redirect } from '@sveltejs/kit';
import { accountsReady, siteAuth } from '$lib/server/account/site.js';

// End the session: Better Auth forgets it and clears the cookie.
export async function POST(event) {
  await accountsReady();
  try {
    await siteAuth().api.signOut({ headers: event.request.headers });
  } catch {
    // Nobody was signed in; there is nothing to end.
  }
  redirect(303, '/');
}

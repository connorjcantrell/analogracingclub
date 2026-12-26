import { json } from '@sveltejs/kit';
import { setLink } from '$lib/server/discord/roles.js';
import { listDrivers } from '$lib/server/api/queries.js';

// PATCH { discordUserId }: link the driver to a member of the club's Discord,
// for the roles the site keeps in step; null or empty unlinks them.
export async function PATCH({ params, request }) {
  const body = await request.json().catch(() => null);
  if (!body || !('discordUserId' in body)) return json({ error: 'say who: { "discordUserId": "<Discord user id>" } or null' }, { status: 400 });
  const custId = Number(params.id);
  if (!(await listDrivers()).some((d) => d.custId === custId)) return json({ error: 'no such driver' }, { status: 404 });
  try {
    return json({ ok: true, custId, discordUserId: await setLink(custId, body.discordUserId) });
  } catch (e) {
    return json({ error: e.message }, { status: 400 });
  }
}

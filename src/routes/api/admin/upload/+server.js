import { json } from '@sveltejs/kit';
import { uploadEvent } from '$lib/server/upload/index.js';
import { EVENT_KINDS } from '$lib/server/club/index.js';
import { UPLOAD_MAX_BYTES } from '$lib/server/config.js';
import { discordConfigured, postResultToDiscord } from '$lib/server/discord/index.js';
import { rolesConfigured, syncGoodCompany } from '$lib/server/discord/roles.js';

// POST: the body is an iRacing event file. The address says what the event is:
//   ?championship=<slug>&round=<n>         a championship round, scored under
//                                          the championship's points format
//   ?single=1&name=&format=<id>            a single session
//   ?special=1&name=&format=<id>           a special event
//   &stake=0                               leave the event out of stake
// A single session or special event is assigned its points format here, by
// its short id (such as incremental/v1).
//
// Once the event is in, its summary is posted to the club's Discord (see
// $lib/server/discord): the answer's `discord` says it went, or why not; a
// failed post never fails the upload. Null with no webhook configured. Then
// the "Good Company" role is brought in step with the season's rates (see
// $lib/server/discord/roles.js): `roles` says what changed, or why not.
export async function POST({ request, url }) {
  const q = url.searchParams;
  const stakeExcluded = q.get('stake') === '0';
  let what;
  if (q.get('single') === '1' || q.get('special') === '1') {
    what = { kind: q.get('special') === '1' ? EVENT_KINDS.special : EVENT_KINDS.single, name: q.get('name'), pointsFormat: q.get('format'), stakeExcluded };
  } else {
    if (!q.get('championship')) return json({ error: 'say what the event is: championship and round, or single=1, or special=1' }, { status: 400 });
    what = { kind: EVENT_KINDS.round, championship: q.get('championship'), round: Number(q.get('round')), stakeExcluded };
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > UPLOAD_MAX_BYTES) return json({ error: 'invalid upload: file too large' }, { status: 400 });
  let done;
  try {
    done = await uploadEvent(bytes, what);
  } catch (e) {
    return json({ error: `upload failed: ${e.message}` }, { status: 400 });
  }
  const discord = discordConfigured() ? await postResultToDiscord(String(done.eventId)).catch((e) => ({ error: e.message })) : null;
  const roles = rolesConfigured() ? await syncGoodCompany().catch((e) => ({ error: e.message })) : null;
  return json({ ok: true, ...done, discord, roles });
}

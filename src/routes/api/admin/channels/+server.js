import { json } from '@sveltejs/kit';
import { listChannels, addChannel } from '$lib/server/videos/index.js';

export async function GET() {
  return json(await listChannels());
}

// POST { channel }: a channel URL, @handle or id. Resolves it, keeps it and
// reads its feed straight away.
export async function POST({ request }) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid JSON' }, { status: 400 });
  const res = await addChannel(body.channel);
  if (res.error) return json({ error: res.error }, { status: 400 });
  return json({ ok: true, id: res.channel.id, name: res.channel.name, added: res.added ?? 0 });
}

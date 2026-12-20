import { json } from '@sveltejs/kit';
import { latestEvent } from '$lib/server/views.js';

export async function GET() {
  const latest = await latestEvent();
  return latest ? json(latest) : json({ error: 'no events yet' }, { status: 404 });
}

import { json } from '@sveltejs/kit';
import { getSubsession } from '$lib/server/api/queries.js';
import { eventIdOf } from '$lib/server/results.js';

export async function GET({ params }) {
  const doc = await getSubsession(eventIdOf(params.id));
  return doc ? json(doc) : json({ error: 'event not found' }, { status: 404 });
}

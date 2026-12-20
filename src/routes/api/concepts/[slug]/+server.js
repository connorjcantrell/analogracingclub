import { json } from '@sveltejs/kit';
import { getConcept } from '$lib/server/api/queries.js';

export async function GET({ params }) {
  const concept = await getConcept(params.slug);
  return concept ? json(concept) : json({ error: 'concept not found' }, { status: 404 });
}

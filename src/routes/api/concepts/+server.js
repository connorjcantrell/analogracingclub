import { json } from '@sveltejs/kit';
import { listConcepts } from '$lib/server/api/queries.js';

// The club's concept graph, as stored in the graph: every concept with its
// label, definition, example and relations.
export async function GET() {
  return json(await listConcepts());
}

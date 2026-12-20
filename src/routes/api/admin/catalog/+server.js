import { json } from '@sveltejs/kit';
import { readCatalog } from '$lib/server/catalog/index.js';

// The car and track catalogs, for the admin's poll form: every car series
// with whether it is analog, and every track with its layouts.
export async function GET() {
  return json(await readCatalog());
}

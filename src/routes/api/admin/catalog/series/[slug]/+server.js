import { json } from '@sveltejs/kit';
import { nameSeries } from '$lib/server/catalog/index.js';

// Give a car series the admin's own name (an empty name goes back to the catalog's).
export async function PATCH({ params, request }) {
  try {
    const body = await request.json().catch(() => ({}));
    return json(await nameSeries(params.slug, body.name));
  } catch (e) {
    return json({ error: e.message }, { status: e.message === 'series not found' ? 404 : 400 });
  }
}

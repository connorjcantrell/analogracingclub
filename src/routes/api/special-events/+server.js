import { json } from '@sveltejs/kit';
import { specialEventsView } from '$lib/server/views.js';

export async function GET() {
  return json(await specialEventsView());
}

import { json } from '@sveltejs/kit';
import { listPointsFormats } from '$lib/server/points/index.js';

export async function GET() {
  return json(await listPointsFormats());
}

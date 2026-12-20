import { error } from '@sveltejs/kit';
import { originalFile } from '$lib/server/upload/index.js';

// GET: the event file exactly as it was uploaded, from the file store.
export async function GET({ params }) {
  const file = await originalFile(params.id);
  if (!file) error(404, 'No stored file for this event.');
  return new Response(file.bytes, {
    headers: { 'content-type': file.mediaType, 'content-disposition': `attachment; filename="eventresult-${Number(params.id)}.json"` },
  });
}

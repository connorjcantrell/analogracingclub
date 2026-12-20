import { error, redirect } from '@sveltejs/kit';
import { FORMAT_SECTIONS, FORMER_SECTIONS } from '$lib/format-sections.js';

// A shareable address for one Format subsection: /format/feature-points lands
// on the Feature Points heading of the About page. Unknown sections are a 404.
export function GET({ params }) {
  const section = FORMER_SECTIONS[params.section] ?? params.section;
  if (!FORMAT_SECTIONS.some(([id]) => id === section)) error(404, 'No such format section');
  redirect(302, `/about#${section}`);
}

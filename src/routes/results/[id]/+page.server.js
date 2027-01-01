import { error, redirect } from '@sveltejs/kit';
import { resultEvent, eventIdOf } from '$lib/server/results.js';
import { resultsLink } from '$lib/format.js';

// An event's address is its iRacing id. Older links carried the championship
// first ("fall-2026:88714493"); they go to the event's own address.
export async function load({ params }) {
  const id = eventIdOf(params.id);
  if (id !== params.id) redirect(301, resultsLink(id));
  const event = await resultEvent(id);
  if (!event) error(404, 'No such event.');
  return { event };
}

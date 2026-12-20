import { listSeries, latestRaceBySeries } from './api/queries.js';
import { publicSeries } from './views.js';

// The default championship when the URL names none: the one still running
// that raced most recently, so a fresh result promotes it to the front. Falls
// back to whichever championship raced most recently, then list order.
async function defaultSlug(containers) {
  if (!containers.length) return null;
  const latest = await latestRaceBySeries();
  const active = containers.filter((s) => s.status === 'active' && latest.has(s.slug));
  const pool = active.length ? active : containers;
  const ranked = [...pool].sort((a, b) => (latest.get(b.slug) ?? '').localeCompare(latest.get(a.slug) ?? ''));
  return ranked[0].slug;
}

// The championship the standings page shows: ?series= when valid, else the
// default above. Returns the picker's choices alongside the pick.
export async function pickSeries(url) {
  const containers = (await listSeries()).map(publicSeries);
  const want = url.searchParams.get('series');
  const slug = !containers.length ? null
    : containers.some((s) => s.slug === want) ? want
    : await defaultSlug(containers);
  return { containers, slug };
}

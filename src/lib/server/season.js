import { startEpoch } from '../format.js';
import { seasonAt, seasonWindows, seasonConflict } from '../seasons.js';
import { saveSeason, removeSeason, slugify, SLUG_RE } from './club/index.js';
import { snapshot } from './read/index.js';
import { reprocessAll } from './upload/index.js';

export { seasonAt, seasonWindows, seasonConflict, slugify };

// Seasons: a window of time with a start date and an optional end (see
// ../seasons.js for the window rules). Windows never overlap, so at any
// instant at most one season is current. Every event belongs to the season
// its start time falls in; processing records that link, so every stored
// event is processed again whenever a season is created, moved or deleted.

export const SEASON_SLUG_RE = SLUG_RE;

// A season date is a club-calendar day ("YYYY-MM-DD", from a date picker):
// the window opens or closes at midnight Pacific. Blank → null; unreadable →
// undefined (callers reject it).
export const seasonDate = (raw) => {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const t = startEpoch(`${s.slice(0, 10)}T00:00`);
  return t == null ? undefined : new Date(t);
};

export const publicSeason = (s) => (s ? {
  slug: s.slug, name: s.name,
  startsAt: new Date(s.startsAt).toISOString(), endsAt: s.endsAt ? new Date(s.endsAt).toISOString() : null,
} : null);

/** Every season, newest first, each with its slug and its effective end. */
export async function listSeasons() {
  return seasonWindows((await snapshot()).club.seasons).reverse();
}

/** The season running at `at` (now by default), or null. */
export async function currentSeason(at = new Date()) {
  return seasonAt(await listSeasons(), at);
}

/** Create a season. Throws an admin-facing message. */
export async function createSeason({ name, startsAt, endsAt = null }) {
  const n = String(name ?? '').trim();
  const slug = slugify(n);
  if (!n || !SEASON_SLUG_RE.test(slug)) throw new Error('Name the season (letters or digits), e.g. "Fall 2026".');
  const all = await listSeasons();
  if (all.some((s) => s.slug === slug)) throw new Error(`A season with the slug ${slug} already exists.`);
  const conflict = seasonConflict({ slug, name: n, startsAt, endsAt }, all);
  if (conflict) throw new Error(conflict);
  await saveSeason({ slug, name: n, startsAt, endsAt });
  await reprocessAll();
  return slug;
}

/** Rename or move a season (endsAt null clears the end). Throws an admin-facing message. */
export async function updateSeason(slug, { name, startsAt, endsAt } = {}) {
  const all = await listSeasons();
  const cur = all.find((s) => s.slug === slug);
  if (!cur) throw new Error('Season not found.');
  const set = {};
  if (name !== undefined) { const n = String(name).trim(); if (!n) throw new Error('A season needs a name.'); set.name = n; }
  if (startsAt !== undefined) set.startsAt = startsAt;
  if (endsAt !== undefined) set.endsAt = endsAt;
  const next = { slug, name: set.name ?? cur.name, startsAt: set.startsAt ?? cur.startsAt, endsAt: 'endsAt' in set ? set.endsAt : cur.endsAt };
  const conflict = seasonConflict(next, all);
  if (conflict) throw new Error(conflict);
  if (Object.keys(set).length) { await saveSeason(next); await reprocessAll(); }
  return set;
}

/** Delete a season: its championship stays, without a season, and every event is processed again. */
export async function deleteSeason(slug) {
  if (!(await listSeasons()).some((s) => s.slug === slug)) throw new Error('Season not found.');
  await removeSeason(slug);
  await reprocessAll();
}

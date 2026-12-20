// Championships: a season's one scored competition, with the schedule of
// rounds it specifies. These are the admin's writers; reading goes through
// the read model (../read).
import { loadClub, saveChampionship, removeChampionship, SLUG_RE, EVENT_KINDS } from './index.js';
import { listPointsFormats } from '../points/index.js';
import { reprocessAll, removeEvent } from '../upload/index.js';

/** A schedule as given by the admin form, tidied: rounds numbered from 1, in order. */
export function cleanSchedule(schedule) {
  if (!Array.isArray(schedule)) throw new Error('schedule must be a list of rounds');
  return schedule.map((r, i) => ({
    round: i + 1,
    track: r?.track ? String(r.track).trim().slice(0, 120) || null : null,
    date: r?.date ? String(r.date).trim().slice(0, 40) || null : null,
    doublePoints: r?.doublePoints === true,
  }));
}

async function check({ season, pointsFormat, droppedRounds }, { club, slug }) {
  const out = {};
  if (season !== undefined) {
    if (season === null || season === '') out.season = null;
    else {
      if (!club.seasons.some((s) => s.slug === season)) throw new Error('season not found');
      const other = club.championships.find((c) => c.season === season && c.slug !== slug);
      if (other) throw new Error(`a season holds one championship, and ${other.name} is already this season's`);
      out.season = season;
    }
  }
  if (pointsFormat !== undefined) {
    const format = (await listPointsFormats()).find((f) => f.id === pointsFormat);
    if (!format) throw new Error('unknown points format');
    out.pointsFormat = format.iri;
  }
  if (droppedRounds !== undefined) {
    if (!Number.isInteger(droppedRounds) || droppedRounds < 0) throw new Error('dropped rounds must be a whole number, 0 or more');
    out.droppedRounds = droppedRounds;
  }
  return out;
}

/** Create a championship with `rounds` empty rounds on its schedule. */
export async function createChampionship({ slug, name, season = null, pointsFormat, droppedRounds = 0, rounds = 0 }) {
  const s = String(slug ?? '').trim(), n = String(name ?? '').trim();
  if (!SLUG_RE.test(s) || !n) throw new Error('slug (kebab-case) and name required');
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 50) throw new Error('say how many rounds the championship specifies (1 to 50)');
  const club = await loadClub();
  if (club.championships.some((c) => c.slug === s)) throw new Error('slug already exists');
  const fields = await check({ season, pointsFormat: pointsFormat ?? '', droppedRounds }, { club, slug: s });
  await saveChampionship({ slug: s, name: n, ...fields, schedule: Array.from({ length: rounds }, (_, i) => ({ round: i + 1 })) });
  return s;
}

/** Change a championship. Only the fields given are changed. */
export async function updateChampionship(slug, patch = {}) {
  const club = await loadClub();
  const cur = club.championships.find((c) => c.slug === slug);
  if (!cur) throw new Error('championship not found');
  const next = { ...cur, ...(await check(patch, { club, slug })) };
  if (patch.name != null) { const n = String(patch.name).trim(); if (!n) throw new Error('name cannot be empty'); next.name = n; }
  // The schedule is the admin's to set, whatever has been uploaded: a round
  // with an event can be taken off it, and that event still counts.
  if (patch.schedule != null) next.schedule = cleanSchedule(patch.schedule);
  await saveChampionship(next);
  // A different points format changes what every round paid.
  if (next.pointsFormat !== cur.pointsFormat) await reprocessAll();
  return next;
}

/** Delete a championship, its schedule and its rounds' events. The stored files stay. */
export async function deleteChampionship(slug) {
  const club = await loadClub();
  if (!club.championships.some((c) => c.slug === slug)) throw new Error('championship not found');
  let events = 0;
  for (const e of club.events.values()) if (e.kind === EVENT_KINDS.round && e.championship === slug && await removeEvent(e.id)) events += 1;
  await removeChampionship(slug);
  return { events };
}

// A driver's profile for one season: where they rank in performance and in
// cleanliness, their stake, and their record. Everything here is read off
// the season's stake (../stake) and its championship's standings
// (../standings); nothing is stored.
//
//   Performance rank   place among the season's drivers by the points they
//                      were paid in it, most first
//   Cleanliness rank   place among the season's drivers by incidents per
//                      corner, lowest first; a provisional driver has none yet
//
// Drivers level on the figure share a place.
import { computeStake } from '../stake/index.js';
import { computeStandings } from '../standings/index.js';
import { MIN_RACES, WINDOW_RACES } from '../../stake-rules.js';

/** A place among `values`: one more than the number of values that beat `mine`. */
const place = (values, mine, beats) => 1 + values.filter((v) => beats(v, mine)).length;
const more = (a, b) => a > b;
const less = (a, b) => a < b;

/**
 * One driver's profile, from a season's stake as computeStake() returns it.
 * Pure. Null when the driver took no part in the season.
 *   performance  { rank, of, points }
 *   cleanliness  { rank, of, ipc, cleanest } or, for a provisional driver,
 *                { rank: null, of, ipc, races, needed, window }
 *   stake        { stake, rank, of, eligible, entered, needed, window }: a
 *                provisional driver's stake is calculated like any other,
 *                but they hold no rank until it is firm
 *   clean        whether the driver wears the clean check (see isClean)
 *   record       { events, wins, top5, top10, best }
 *   events       the season's events since their first, newest first:
 *                { id, round, title, track, date, finish, earned, stake }
 */
export function profileOf(stake, custId) {
  const drivers = stake?.drivers ?? [];
  const me = drivers.find((d) => d.custId === custId);
  if (!me) return null;

  const performance = { rank: place(drivers.map((d) => d.points), me.points, more), of: drivers.length, points: me.points };

  const rated = drivers.filter((d) => !d.fixed && d.ipc != null);
  const cleanliness = me.fixed || me.ipc == null
    ? { rank: null, of: rated.length, ipc: me.ipc ?? null, races: me.entered, needed: MIN_RACES, window: WINDOW_RACES }
    : { rank: place(rated.map((d) => d.ipc), me.ipc, less), of: rated.length, ipc: me.ipc, cleanest: me.cleanest };

  const holders = drivers.filter((d) => d.eligible);
  const stakeView = {
    stake: me.stake, eligible: me.eligible,
    rank: me.eligible ? place(holders.map((d) => d.stake), me.stake, more) : null, of: holders.length,
    entered: me.entered, needed: MIN_RACES, window: WINDOW_RACES,
  };

  const raced = me.path.filter((p) => p.finish != null);
  const record = {
    events: me.races,
    wins: raced.filter((p) => p.finish === 1).length,
    top5: raced.filter((p) => p.finish <= 5).length,
    top10: raced.filter((p) => p.finish <= 10).length,
    best: raced.length ? Math.min(...raced.map((p) => p.finish)) : null,
  };

  const stepOf = new Map(stake.steps.map((st) => [st.id, st]));
  const events = me.path.map((p) => {
    const st = stepOf.get(p.id);
    return { id: p.id, round: st?.round ?? null, title: st?.title ?? null, track: st?.track ?? null, date: st?.date ?? null, finish: p.finish, earned: p.earned, stake: p.stake };
  }).reverse();

  return { custId: me.custId, displayName: me.displayName, performance, cleanliness, clean: Boolean(me.clean), stake: stakeView, record, events };
}

/** A driver's place in a championship's standings, with the figures the standings page shows. Pure. */
export function standingOf(standings, custId) {
  const rows = standings?.standings ?? [];
  const i = rows.findIndex((r) => r.custId === custId);
  if (i < 0) return null;
  const r = rows[i];
  return { position: i + 1, of: rows.length, total: r.total, starts: r.starts, wins: r.wins, top5: r.top5, top10: r.top10, poles: r.poles, lapsLed: r.lapsLed, fastFours: r.fastFours };
}

/** The profile of one driver for one season, with their place in its championship. */
export async function driverProfile({ custId, seasonSlug }) {
  const stake = await computeStake({ seasonSlug });
  const profile = profileOf(stake, custId);
  const championships = [];
  for (const c of stake.series ?? []) {
    const standing = standingOf(await computeStandings({ seriesSlug: c.slug }), custId);
    if (standing) championships.push({ slug: c.slug, name: c.name, ...standing });
  }
  return { season: stake.season, drivers: stake.drivers.length, profile, championships };
}

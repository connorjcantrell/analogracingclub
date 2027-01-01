// Polls, the part that is pure arithmetic: stake points, a poll's status,
// what a ballot may hold, the tally, the winners, and the no-repeat rule for
// schedule polls. Nothing here reads or writes the graph (see ./index.js).
//
// The rules, as the concept graph has them (each concept's IRI is
// https://analogracingclub.com/concept/<slug>, the slug being the term in lower case
// with hyphens: stake-points, allocation, tally, tie-break, poll-winner,
// follow-on-poll, no-repeat-track-rule, schedule-poll):
//
//   Stake points   whole points shared among the drivers who hold stake, in
//                  proportion to it, adding up exactly to the poll's total
//   Allocation     the stake points a ballot puts on one option
//   Tally          the stake points on each option, added up across ballots
//   Tie-break      options level on points: the one more drivers put points
//                  on ranks higher, then the one listed first
//   Poll winner    the options with the most points, up to the winner count;
//                  an option nobody put points on is never one
//   Follow-on poll made after another has closed, with that poll's winners
//                  as its options and a winner count of its own, starting
//                  from zero
//   No-repeat rule a track fills at most one round of a championship's
//                  schedule, in one layout only; where schedule polls would
//                  place it twice, the round where it holds more points keeps
//                  it and the other takes its next track
//   Order          a poll for a single round decides that round; a poll for
//                  several rounds elects that many tracks and not their
//                  order, which is decided afterwards

/** What a poll can be. The values are the concept graph's own names. */
export const POLL_KINDS = { car: 'car-poll', track: 'track-poll', schedule: 'schedule-poll' };
/** What a poll's options are: a shortlist of cars feeds a car poll, of tracks a track or schedule poll. */
export const optionsAre = (kind) => (kind === POLL_KINDS.car ? 'cars' : 'tracks');

/**
 * Share `total` whole stake points among holders in proportion to their
 * weight. Each gets the whole part of their exact share, and the points left
 * over go one each to the largest remainders (then the larger weight, then
 * the lower customer id), so the shares always add up to `total`. A holder
 * whose share comes to 0 is left out.
 *   holders  [{ custId, weight }]   →   Map custId → points
 */
export function shareStakePoints(holders, total = 100) {
  const list = holders.filter((h) => h.weight > 0);
  const sum = list.reduce((a, h) => a + h.weight, 0);
  const out = new Map();
  if (!(sum > 0) || !(total > 0)) return out;
  const rows = list.map((h) => {
    const exact = (total * h.weight) / sum;
    // A share a hair under a whole number through rounding error is that whole number.
    const whole = Math.floor(exact + 1e-9);
    return { custId: h.custId, weight: h.weight, whole, rest: exact - whole };
  });
  let left = total - rows.reduce((a, r) => a + r.whole, 0);
  for (const r of [...rows].sort((a, b) => b.rest - a.rest || b.weight - a.weight || a.custId - b.custId)) {
    if (left <= 0) break;
    r.whole += 1;
    left -= 1;
  }
  for (const r of rows) if (r.whole > 0) out.set(r.custId, r.whole);
  return out;
}

/**
 * Poll status (https://analogracingclub.com/concept/poll-status): not started
 * while the poll has no window, scheduled before the window opens, open inside
 * it (the poll window, https://analogracingclub.com/concept/poll-window),
 * closed from its closing moment on.
 */
export function pollStatus({ opensAt, closesAt }, now = new Date()) {
  if (!opensAt || !closesAt) return 'not-started';
  const t = new Date(now).getTime();
  if (t < new Date(opensAt).getTime()) return 'scheduled';
  return t < new Date(closesAt).getTime() ? 'open' : 'closed';
}

/**
 * The rounds a schedule poll decides, from what the admin typed: a list of
 * numbers, or text such as "1, 7" or "2-6". Sorted, each once. Throws on
 * anything that is not a round number.
 */
export function roundsOf(input) {
  const parts = Array.isArray(input) ? input.map(String) : String(input ?? '').split(/[\s,]+/).filter(Boolean);
  const out = new Set();
  for (const part of parts) {
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    const single = /^\d+$/.test(part);
    if (!range && !single) throw new Error(`"${part}" is not a round number`);
    const from = Number(range ? range[1] : part), to = Number(range ? range[2] : part);
    if (from < 1 || to < from || to > 200) throw new Error(`"${part}" is not a run of round numbers`);
    for (let r = from; r <= to; r += 1) out.add(r);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * A ballot as it may be saved: option key → whole stake points, zeros left
 * out. Throws a message fit to show when an option is not the poll's, an
 * amount is not a whole number from 0, or the ballot places more than the
 * driver holds. A driver need not place everything.
 */
export function cleanAllocations(allocations, { options, points }) {
  if (allocations == null || typeof allocations !== 'object' || Array.isArray(allocations)) throw new Error('a ballot lists options, each with the stake points placed on it');
  const known = new Set(options.map((o) => o.key));
  const out = {};
  let placed = 0;
  for (const [key, raw] of Object.entries(allocations)) {
    if (!known.has(key)) throw new Error(`"${key}" is not an option of this poll`);
    if (raw === '' || raw == null) continue;
    const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isInteger(n) || n < 0) throw new Error('stake points are placed in whole numbers, 0 or more');
    if (n > 0) { out[key] = n; placed += n; }
  }
  if (placed > points) throw new Error(`that places ${placed} stake points, and you hold ${points} in this poll`);
  return out;
}

/** The stake points a ballot places. */
export const placedOf = (allocations) => Object.values(allocations ?? {}).reduce((a, n) => a + n, 0);

/**
 * The tally: every option with the stake points on it and how many drivers
 * put points there, ranked by points, then by the tie-break. Points on
 * something that is not an option are not counted.
 *   options  [{ key, label, order }]     ballots  iterable of { allocations }
 */
export function tally(options, ballots) {
  const rows = new Map(options.map((o) => [o.key, { key: o.key, label: o.label, order: o.order, track: o.track ?? null, points: 0, supporters: 0 }]));
  for (const b of ballots) {
    for (const [key, n] of Object.entries(b.allocations ?? {})) {
      const row = rows.get(key);
      if (!row || !(n > 0)) continue;
      row.points += n;
      row.supporters += 1;
    }
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.supporters - a.supporters || a.order - b.order);
}

/**
 * What the no-repeat rule goes by: an option's track where it is known, so
 * that two layouts of one track are the same track; otherwise the option.
 */
export const trackKey = (o) => o.track ?? o.key;

/** A poll's winners: the top of the tally, up to the winner count, leaving out options with no points. */
export const winnersOf = (ranked, winnerCount) => ranked.filter((r) => r.points > 0).slice(0, winnerCount);

/**
 * Place the tracks of schedule polls that closed at the same moment onto
 * their rounds, under the no-repeat rule. `taken` (track key → { round, poll })
 * holds what earlier polls of the same championship already placed, and is
 * added to.
 *
 * Tracks are placed one at a time, the most stake points first. A poll for
 * one round gives that round its track. A poll for several rounds elects
 * that many tracks from the top of its tally and does not say which round
 * each takes (`round` is null): their order is decided afterwards. A track
 * already elected, in any layout, is passed over, and the poll takes its
 * next. When two polls would place the same track, the one where it holds
 * more points keeps it; level on points, the earlier round keeps it.
 *
 *   polls  [{ slug, rounds, ranked }]      ranked rows may carry `track`
 *   taken  Map track → { round, poll, as } (`as` is the option that holds it)
 *   →  Map slug → { placed: [{ round, key, label, points, supporters }],
 *                   passed: [{ key, label, points, round, poll, as }],   tracks passed over, with where they went
 *                   open: [round] }                                      as many rounds as are left without a track
 */
export function placeTogether(polls, taken = new Map()) {
  const out = new Map(polls.map((p) => [p.slug, { placed: [], passed: [], open: [] }]));
  const state = polls.map((p) => ({ slug: p.slug, rounds: [...p.rounds].sort((a, b) => a - b), next: 0, queue: p.ranked.filter((r) => r.points > 0) }));
  for (;;) {
    let best = null;
    for (const s of state) {
      if (s.next >= s.rounds.length) continue;
      while (s.queue.length && taken.has(trackKey(s.queue[0]))) {
        const o = s.queue.shift();
        out.get(s.slug).passed.push({ key: o.key, label: o.label, points: o.points, ...taken.get(trackKey(o)) });
      }
      const o = s.queue[0];
      if (!o) continue;
      if (!best || o.points > best.o.points || (o.points === best.o.points && s.rounds[s.next] < best.s.rounds[best.s.next])) best = { s, o };
    }
    if (!best) break;
    const { s, o } = best;
    // Only a poll for a single round says which round its track takes.
    const round = s.rounds.length === 1 ? s.rounds[0] : null;
    s.next += 1;
    s.queue.shift();
    taken.set(trackKey(o), { round, poll: s.slug, as: o.label });
    out.get(s.slug).placed.push({ round, key: o.key, label: o.label, points: o.points, supporters: o.supporters });
  }
  for (const s of state) out.get(s.slug).open = s.rounds.slice(s.next);
  return out;
}

/**
 * The same for every closed schedule poll of one championship: polls are
 * taken in the order they closed, and those that closed at the same moment
 * are placed together.
 *   polls  [{ slug, rounds, closesAt, ranked }]
 */
export function placeRounds(polls) {
  const out = new Map();
  const taken = new Map();
  const byClose = new Map();
  for (const p of polls) {
    const t = new Date(p.closesAt).getTime();
    (byClose.get(t) ?? byClose.set(t, []).get(t)).push(p);
  }
  for (const t of [...byClose.keys()].sort((a, b) => a - b)) for (const [slug, v] of placeTogether(byClose.get(t), taken)) out.set(slug, v);
  return out;
}

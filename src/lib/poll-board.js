// The poll page's arithmetic, kept apart from the page so it can be tested:
// the tally as a driver sees it while they place points, who would win now,
// the search over options, and the time left.
//
// The rules are the server's own (see src/lib/server/poll/tally.js): options
// rank by stake points, then by how many drivers put points on them, then by
// the order they are listed in; an option with no points never wins.

/** A ballot's allocations with the zeros left out. */
export const clean = (allocations) => Object.fromEntries(Object.entries(allocations ?? {}).filter(([, n]) => n > 0));

/** The stake points a ballot places. */
export const placedOf = (allocations) => Object.values(allocations ?? {}).reduce((a, n) => a + (n > 0 ? n : 0), 0);

/** Whether two ballots place the same points on the same options. */
export function sameAllocations(a, b) {
  const x = clean(a), y = clean(b);
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k]);
}

/**
 * The tally as this driver sees it now. The server's tally already counts
 * their saved ballot, so that is taken out and what they have on the page is
 * put in: their own clicks show at once, before the save has come back.
 *
 *   options   [{ key, label, image? }] in listed order
 *   standing  [{ key, points, supporters }] from the server, or null
 *   saved     the driver's ballot as the server has it (key → points)
 *   mine      what the page shows for them now (key → points)
 *   →  [{ key, label, image, order, mine, points, supporters, rank }], ranked
 */
export function liveTally(options, standing, saved = {}, mine = saved) {
  const from = new Map((standing ?? []).map((r) => [r.key, r]));
  const rows = options.map((o, i) => {
    const s = from.get(o.key);
    const was = saved?.[o.key] ?? 0, now = mine?.[o.key] ?? 0;
    return {
      key: o.key, label: o.label, image: o.image ?? null, track: o.track ?? null, order: i, mine: now,
      points: Math.max(0, (s?.points ?? 0) - was + now),
      supporters: Math.max(0, (s?.supporters ?? 0) - (was > 0 ? 1 : 0) + (now > 0 ? 1 : 0)),
    };
  });
  const ranked = rows.sort((a, b) => b.points - a.points || b.supporters - a.supporters || a.order - b.order);
  ranked.forEach((r, i) => { r.rank = i + 1; });
  return ranked;
}

/**
 * The options that would win if the poll closed now: from the top of the
 * tally, up to `cut`, those that hold points. With `oneLayout` (a schedule
 * poll) a track counts once: a second layout of a track already in is passed
 * over and the next option moves up, as the no-repeat rule has it.
 *   →  { in: Set of keys, last: the key of the lowest one in, passed: Map key → the label that holds its track }
 */
export function electedNow(ranked, cut, oneLayout = false) {
  const inKeys = new Set(), passed = new Map(), tracks = new Map();
  let last = null;
  for (const r of ranked) {
    if (inKeys.size >= cut || !(r.points > 0)) break;
    const track = oneLayout ? (r.track ?? r.key) : r.key;
    if (tracks.has(track)) { passed.set(r.key, tracks.get(track)); continue; }
    tracks.set(track, r.label);
    inKeys.add(r.key);
    last = r.key;
  }
  return { in: inKeys, last, passed };
}

/** How many of the ranked options would win if the poll closed now: the top `cut` that hold points. */
export const winningNow = (ranked, cut) => electedNow(ranked, cut).in.size;

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Whether a label answers a search: every word typed is somewhere in it. Accents and case do not matter. */
export function matches(label, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const text = fold(label);
  return words.every((w) => text.includes(w));
}

/**
 * The time left, short enough for a heading: "6d 4h", "3h 12m", "12m 05s",
 * "45s". Null once there is none.
 */
export function timeLeft(ms) {
  if (!(ms > 0)) return null;
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

/** A run of round numbers in words: "2 to 6", "1 and 7", "1, 3 and 5". */
export function roundsText(rounds) {
  const r = [...rounds].sort((a, b) => a - b);
  if (r.length <= 1) return r.join('');
  if (r.length > 2 && r.every((n, i) => i === 0 || n === r[i - 1] + 1)) return `${r[0]} to ${r.at(-1)}`;
  return `${r.slice(0, -1).join(', ')} and ${r.at(-1)}`;
}

/**
 * The polls shown together on one page, and what kind of page that is:
 *   opening-final  two schedule polls held together, one for round 1 and one
 *                  for the championship's last round
 *   middle         one schedule poll that fills several rounds
 *   pair           other schedule polls held together
 *   single         one poll
 * `polls` are those of one page (a poll and any held with it), in any order.
 *   →  { layout, polls (by round), heading }
 */
export function pollPage(polls) {
  const byRound = [...polls].sort((a, b) => (a.rounds?.[0] ?? 0) - (b.rounds?.[0] ?? 0));
  const schedule = (p) => p.kind === 'schedule-poll';
  const [a, b] = byRound;
  const championship = a?.championship?.name ?? '';
  if (byRound.length === 2 && byRound.every((p) => schedule(p) && p.rounds.length === 1) && a.rounds[0] === 1 && b.rounds[0] === b.roundCount) {
    return { layout: 'opening-final', polls: byRound, heading: `${championship}: opening and final rounds` };
  }
  if (byRound.length === 1 && schedule(a) && a.rounds.length > 1) return { layout: 'middle', polls: byRound, heading: `${championship}: rounds ${roundsText(a.rounds)}` };
  if (byRound.length > 1) return { layout: 'pair', polls: byRound, heading: championship ? `${championship}: schedule polls` : a.name };
  return { layout: 'single', polls: byRound, heading: a?.name ?? '' };
}

/** How long after it closes a poll stays on the polls page (https://analogracingclub.com/concept/polls-page). */
export const RECENT_DAYS = 30;

/**
 * The polls page (https://analogracingclub.com/concept/polls-page): the polls
 * running, and those that closed recently, each linking to the poll's own
 * page. `polls` are as pollsFor gives them.
 *   active  open now, and those scheduled to open, soonest first
 *   recent  closed within `days`, latest first
 * A poll that has no window yet, and one closed longer ago, are left out.
 */
export function pollListing(polls, at = new Date(), days = RECENT_DAYS) {
  const t = new Date(at).getTime();
  const closedAt = (p) => new Date(p.closesAt).getTime();
  const active = polls.filter((p) => p.status === 'open' || p.status === 'scheduled')
    .sort((a, b) => (a.status === b.status ? new Date(a.closesAt) - new Date(b.closesAt) : a.status === 'open' ? -1 : 1));
  const recent = polls.filter((p) => p.status === 'closed' && t - closedAt(p) <= days * 86_400_000)
    .sort((a, b) => closedAt(b) - closedAt(a));
  return { active, recent };
}

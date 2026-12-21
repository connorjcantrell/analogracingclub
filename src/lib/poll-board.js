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
      key: o.key, label: o.label, image: o.image ?? null, order: i, mine: now,
      points: Math.max(0, (s?.points ?? 0) - was + now),
      supporters: Math.max(0, (s?.supporters ?? 0) - (was > 0 ? 1 : 0) + (now > 0 ? 1 : 0)),
    };
  });
  const ranked = rows.sort((a, b) => b.points - a.points || b.supporters - a.supporters || a.order - b.order);
  ranked.forEach((r, i) => { r.rank = i + 1; });
  return ranked;
}

/** How many of the ranked options would win if the poll closed now: the top `cut` that hold points. */
export const winningNow = (ranked, cut) => ranked.filter((r) => r.points > 0).slice(0, Math.max(0, cut)).length;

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

// The stake multiplier's constants, in one place: the math (src/lib/server/stake)
// and the Stake page's explanation both read them, so the copy can never
// disagree with the calculation.

/**
 * The rolling window: the club's last this-many races, whatever season (or
 * none) they were filed to. The home page's cleanest-drivers list measures a
 * driver's incidents per corner over the races of the window they ran; Stake
 * measures it over the season's own races among them, so that last season's
 * races open the gate (MIN_RACES) but do not carry a rate into the new one.
 */
export const WINDOW_RACES = 8;
/**
 * Races of the window a driver must have run to hold a firm stake and a
 * calculated multiplier. Under it they are provisional: their stake is
 * calculated and shown like everyone else's (in the muted ink) but is
 * removed when the season closes, their multiplier is fixed at 1, and they
 * do not shape the median.
 */
export const MIN_RACES = 2;
/** The multiplier's floor and ceiling. */
export const MULT_MIN = 0.5;
export const MULT_MAX = 1.5;

/**
 * The corners a lap counts for in the rate: the layout's corners per lap as
 * iRacing reports them, an oval's four included. Null when the event has no
 * count (an event filed before corners were kept), in which case its laps
 * do not count toward the rate at all.
 */
export const countedCorners = (track) => {
  const n = track?.corners;
  return typeof n === 'number' && n > 0 ? n : null;
};

/**
 * How deep a clean driver's green goes: 0 at 1.0x (or anything below), rising
 * in a straight line to 1 at MULT_MAX. The page scales it to its own cap.
 */
export const cleanLevel = (multiplier) => Math.min(1, Math.max(0, (multiplier - 1) / (MULT_MAX - 1)));

/**
 * Pure. Whether a driver wears the clean check, the circle check beside
 * their name wherever it is shown: the stake multiplier's clean side (a
 * calculated multiplier above 1, so cleaner than the season's median), under
 * the club's limit, and at least MIN_RACES rounds of the season's
 * championship completed (a lap or more): a single session or a special
 * event does not count toward it, nor does last season's record, so a
 * newcomer or a returning regular earns it with their second round.
 * `roundsCompleted` is that count, as the stake fold reports it.
 */
export function isClean({ fixed = false, multiplier = 1, ipc = null, roundsCompleted = 0 } = {}) {
  return !fixed && multiplier > 1 && ipcBand(ipc) == null && roundsCompleted >= MIN_RACES;
}

/** What the clean check means on hover, tap or focus. */
export const CLEAN_CHECK_TEXT = `Clean driver: cleaner than the club median this season, with ${MIN_RACES} or more championship rounds completed.`;

/** What a green row means, wherever one shows: on the home page's cleanest list, on the stake page and its card, and on a result. */
export const CLEAN_TITLE = `Cleaner than the club median over its last ${WINDOW_RACES} races`;
export const STAKE_CLEAN_TITLE = 'Cleaner than the club median this season';
export const RESULT_CLEAN_TITLE = 'Cleaner than the field’s median in this race';

/**
 * Pure. How green each rate goes against its field: the stake multiplier's
 * clean side as a level, 0 at the median rising to 1 at the lowest rate, for
 * every rate under the median; nothing for the rest. `rates` is custId →
 * incidents per corner. Plain object custId → level in (0, 1].
 */
export function levelsBelowMedian(rates) {
  const xs = [...rates.values()].sort((a, b) => a - b);
  const n = xs.length;
  if (!n) return {};
  const med = n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
  const best = xs[0];
  const out = {};
  if (med === best) return out;
  for (const [custId, ipc] of rates) if (ipc < med) out[custId] = (med - ipc) / (med - best);
  return out;
}

/**
 * Pure. A result's own clean-driving highlight: each driver's incidents per
 * corner across the event's races (its heat and feature together) against
 * the field's median. One event runs on one layout, so when it has no corner
 * count on file the rate is taken per lap: the order and the levels are the
 * same either way. A driver who completed no laps has no rate.
 */
export function eventCleanLevels(sub) {
  const cpl = countedCorners(sub?.track) ?? 1;
  const rates = new Map();
  for (const [custId, t] of eventTally(sub)) if (t.laps > 0) rates.set(custId, t.incidents / (t.laps * cpl));
  return levelsBelowMedian(rates);
}

/**
 * Pure. Each driver's incidents and laps across an event's races (its heat
 * and feature together), and their incidents per corner there: null with no
 * laps, or when the layout has no corner count on file. Map custId →
 * { incidents, laps, ipc }. A driver in no race session has no entry.
 */
export function eventTally(sub) {
  const cpl = countedCorners(sub?.track);
  const tally = new Map();
  for (const s of sub?.simsessions ?? []) {
    if (s.kind !== 'feature' && s.kind !== 'sprint') continue;
    for (const r of s.results ?? []) {
      const t = tally.get(r.custId) ?? { incidents: 0, laps: 0, ipc: null };
      t.incidents += r.incidents ?? 0;
      t.laps += r.lapsComplete ?? 0;
      tally.set(r.custId, t);
    }
  }
  for (const t of tally.values()) t.ipc = t.laps > 0 && cpl != null ? t.incidents / (t.laps * cpl) : null;
  return tally;
}

/**
 * The club's limit on incidents per corner: a driver at or over IPC_LIMIT in
 * the championship standings is driving more aggressively than the club
 * allows. They have two races to bring it under; still over after that, they
 * sit out the rest of the season, and are welcome back the next. It is read
 * against the same rate the standings show, and for reference a race with
 * four incident points comes to about 0.025, varying with the track.
 */
export const IPC_LIMIT = 0.05;
/** How many races a driver over the limit has to bring it under. */
export const IPC_GRACE_RACES = 2;

/** Pure. 'over' at the limit or above, null beneath (or with no rate). */
export const ipcBand = (ipc) => (ipc == null ? null : ipc >= IPC_LIMIT ? 'over' : null);

const ipc3 = (v) => v.toFixed(3);
/** What a rate in red means on hover (over the limit), by what the rate covers: one race, or a season's standings. */
export const IPC_TITLES = {
  race: {
    over: `Over the club's limit in this race (${ipc3(IPC_LIMIT)} incidents per corner or more). One race over is a warning; the rate that counts is the one in the championship standings.`,
  },
  season: {
    over: `Over the club's limit (${ipc3(IPC_LIMIT)} incidents per corner or more): ${IPC_GRACE_RACES} races to bring it under, or the rest of the season out.`,
  },
};

/**
 * Pure. The band a driver's row carries, which colours its incidents-per-corner
 * figure: `{ band, title, level }`, where band is 'over' when the rate is at
 * the club's limit or above, else 'clean' with its level (0–1) when the driver
 * is cleaner than the median, else null. The limit outranks the green: a
 * driver over it is never shown as clean.
 * `scope` is 'race' or 'season' and picks the titles; `cleanTitle` is the
 * green's own, since each page's green is read against a different field.
 */
export function rowBand({ ipc = null, level = 0, scope = 'race', cleanTitle = CLEAN_TITLE } = {}) {
  const band = ipcBand(ipc);
  if (band) return { band, title: IPC_TITLES[scope][band], level: 0 };
  if (level > 0) return { band: 'clean', title: cleanTitle, level };
  return { band: null, title: undefined, level: 0 };
}

/** Incidents per corner for display: three places, since a clean driver sits well under 0.01. */
export const ipcText = (v) => (v == null ? '—' : v.toFixed(3));

/** A multiplier for display: 1.2 reads 1.20x. */
export const multText = (multiplier) => `${multiplier.toFixed(2)}x`;

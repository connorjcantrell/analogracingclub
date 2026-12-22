import { publicSeries } from '../views.js';
import { publicSeason, listSeasons } from '../season.js';
import { listSeries } from '../api/queries.js';
import { resolveEventType } from '../event-types.js';
import { snapshot } from '../read/index.js';
import { MIN_RACES, WINDOW_RACES, MULT_MIN, MULT_MAX, countedCorners, isClean } from '../../stake-rules.js';

// Stake: a driver's share of every point the season has paid out, scaled by
// how cleanly they raced, as a percentage. It is the club's steering weight:
// when a season closes, a driver's stake becomes the stake points they place
// in the polls that shape the next one (see ../poll), so the page shows not
// just where it stands but how it moved, event by event.
//
// A season is a window of time (see ../season.js), and every event that ran
// inside it counts (the rounds of its championship, single sessions and
// special events) unless the admin left it out at upload (`stakeSeason` on
// the event). Nothing is dropped: dropped rounds are a championship rule,
// not a stake one. Points are each event's totals (double points included),
// so the pool is simply everything paid, and a one-off counts exactly what
// its own points format paid.
//
// The clean-driving multiplier (constants in src/lib/stake-rules.js): each
// driver's incidents per corner over the season's races, placed against the
// field. The window is the club's, not the driver's: the last WINDOW_RACES
// races the club has on file, whatever season (or none) they were filed to.
// A driver's rate is taken over the ones of those they ran that belong to
// the season: a race filed elsewhere (last season's, or one excluded from
// stake) counts toward the gate below but feeds no rate, so a new season
// starts every rate afresh. A race's corners are its laps times the layout's
// corners per lap (see countedCorners). A driver at the median rate is 1.0x. Rougher than the
// median, the multiplier falls in a straight line to MULT_MIN at the roughest
// calculated driver, so only that driver is at the floor and the rest of the
// rough half sit between the floor and 1.0x. Cleaner than the median it
// rises the same way to MULT_MAX at the cleanest driver. A "race" is one event
// (a round's heat and feature count together); practice and qualifying are
// left out, as is any race the driver completed no laps of. A race whose
// event has no corner count on file counts as run but feeds no rate, as does
// one outside the season. Until a driver has run MIN_RACES of the window's
// races the multiplier is fixed at 1.0 and they do not shape the median; a
// driver through the gate with no rated race yet (their only races of the
// window being last season's) is calculated but rateless, so sits at 1.0. Then stake = points × multiplier,
// as a share of the sum of that across the field, so stakes always total 100%.
//
// The same gate marks a stake provisional: a driver under MIN_RACES of the
// club's last WINDOW_RACES races is calculated like everyone else and joins
// the share (so the whole field totals 100%), but holds their stake
// provisionally. The page shows it in the muted ink. When a season closes
// the drivers still provisional are removed before the stake is spent, so a
// newcomer has no say until they have raced a couple of times, and a driver
// who stops racing loses theirs. Last season's regulars hold a firm stake
// from the season's first race, on a rate taken from that race alone.
//
// One honour rides on top: the cleanest driver, the lowest rate among those
// with a calculated multiplier, provided it beats the median. And one mark:
// the clean check (`clean`, see isClean in stake-rules), worn by a driver on
// the multiplier's clean side who has completed MIN_RACES rounds of the
// season's championship, shown beside their name on every page.

// The standings' order: by stake, then points, then name.
const byStake = (a, b) => b.stake - a.stake || b.points - a.points || a.displayName.localeCompare(b.displayName);
const pct = (part, whole) => (whole > 0 ? Math.round((1000 * part) / whole) / 10 : 0);
const round1 = (x) => Math.round(x * 10) / 10;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0;
};

// Sessions in the order they ran. startTime is ISO-8601, so string order is
// chronological; sessions without one fall back to round order.
const byStart = (a, b) =>
  (a.startTime ?? '').localeCompare(b.startTime ?? '') || (a.round ?? 0) - (b.round ?? 0) || String(a._id).localeCompare(String(b._id));

/**
 * The clean-driving multiplier for every driver. Pure. `drivers` carry the
 * races of the window they ran that have a corner count, each { incidents,
 * corners } with corners > 0, and `entered`, how many of the window's races
 * they ran in all (with it left out, the rated races count). Returns
 * { median, byDriver: Map custId → { ipc, multiplier, fixed } }: `ipc` is
 * the incidents-per-corner rate over those races (null with none), `fixed`
 * whether the driver is still under MIN_RACES, in which case the rate is
 * shown but the multiplier stays 1 and the rate shapes neither the median
 * nor the field's extremes. The multiplier is the driver's distance from the
 * median as a fraction of the distance from the median to the field's
 * roughest (or cleanest) calculated rate, scaled to [MULT_MIN, 1] or
 * [1, MULT_MAX]. An unrounded multiplier: round only for display.
 */
export function multipliers(drivers) {
  const rate = new Map();
  for (const d of drivers) {
    if (!d.races.length) continue;
    const incidents = d.races.reduce((a, r) => a + r.incidents, 0);
    const corners = d.races.reduce((a, r) => a + r.corners, 0);
    rate.set(d.custId, incidents / corners);
  }
  const isFixed = (d) => (d.entered ?? d.races.length) < MIN_RACES;
  const rates = drivers.filter((d) => !isFixed(d) && rate.has(d.custId)).map((d) => rate.get(d.custId));
  const med = median(rates);
  const best = rates.length ? Math.min(...rates) : 0;
  const worst = rates.length ? Math.max(...rates) : 0;
  const scale = (ipc) => {
    if (ipc === med) return 1;
    // Rougher: 1 at the median down to MULT_MIN at the roughest driver.
    if (ipc > med) return 1 - (1 - MULT_MIN) * ((ipc - med) / (worst - med));
    // Cleaner: 1 at the median up to MULT_MAX at the cleanest driver.
    return 1 + (MULT_MAX - 1) * ((med - ipc) / (med - best));
  };
  const byDriver = new Map();
  for (const d of drivers) {
    const ipc = rate.get(d.custId) ?? null;
    const fixed = isFixed(d);
    const multiplier = fixed || ipc == null || med === 0 ? 1 : clamp(scale(ipc), MULT_MIN, MULT_MAX);
    byDriver.set(d.custId, { ipc, multiplier, fixed });
  }
  return { median: med, byDriver };
}

/**
 * Pure. One race as the multiplier reads it: each driver's incidents and
 * laps across the event's heat and feature. Map custId → { incidents, laps }.
 */
function raceRuns(d) {
  const raced = new Map();
  for (const s of d.simsessions ?? []) {
    if (s.kind !== 'feature' && s.kind !== 'sprint') continue;
    for (const r of s.results ?? []) {
      const run = raced.get(r.custId) ?? { incidents: 0, laps: 0 };
      run.incidents += r.incidents ?? 0;
      run.laps += r.lapsComplete ?? 0;
      raced.set(r.custId, run);
    }
  }
  return raced;
}

/**
 * Pure. Every driver's record over the window: of the last WINDOW_RACES
 * docs (by start time), the races they completed a lap of. `entered` counts
 * them all; `races` carries the ones with a corner count, oldest first, each
 * { incidents, corners } (corners being laps × the layout's counted corners
 * per lap), as the multiplier reads them. Map custId → { entered, races }.
 */
export function windowRecords(docs) {
  const out = new Map();
  for (const d of [...docs].sort(byStart).slice(-WINDOW_RACES)) {
    const cpl = countedCorners(d.track);
    for (const [custId, run] of raceRuns(d)) {
      if (!(run.laps > 0)) continue;
      const rec = out.get(custId) ?? { entered: 0, races: [] };
      rec.entered += 1;
      if (cpl != null) rec.races.push({ incidents: run.incidents, corners: run.laps * cpl });
      out.set(custId, rec);
    }
  }
  return out;
}


/**
 * Fold the sessions filed to a season into per-driver stake trajectories. Pure.
 * `isRound(doc)` says whether a doc is a round of the season's own series (it
 * then keeps its round number; by default any doc with a round is) and
 * `multiplier(doc)` its points multiplier (1 by default). `history` is every
 * other session on file, from any season or none: they pay nothing and are
 * no step, but the races in them count toward each driver's MIN_RACES of
 * the club's window, in time order with the season's own. They feed no
 * rate: incidents per corner is the season's alone.
 * Returns:
 *   steps    — the sessions that have run, in order: { id, seriesSlug, round,
 *              title, kind, track, config, date, pool } where pool is every
 *              point paid across the field up to and including that session,
 *              round is null for a session that is not one of the season's
 *              rounds (seriesSlug is null for a single session), and kind is
 *              'league' for a round, else what `kindOf` says
 *   pool     — the final pool
 *   drivers  — sorted by current stake, then points: { custId, displayName,
 *              points, races, roundsCompleted, history, entered, eligible, ipc,
 *              multiplier, fixed, cleanest, clean, stake,
 *              change, ipcChange, posChange, path: [{ id, points, stake,
 *              earned, finish, ipc, raceIpc, pos }] }. `races` is the
 *              season's sessions the driver took part in (a finish, or
 *              points), `roundsCompleted` how many rounds of the season's
 *              championship they completed a lap of (single sessions and
 *              special events not among them), `entered` how many of the club's last WINDOW_RACES
 *              races they completed a lap of, `history` how many of those
 *              are the season's own with a corner count, and so feed the
 *              rate, and `eligible`
 *              whether `entered` has reached MIN_RACES (until it has, the
 *              stake is provisional: held and shown, but removed at the
 *              season's close),
 *              `ipc`, `multiplier` and `fixed` the multiplier's parts after
 *              the latest session, `cleanest` marks the lowest rate in the
 *              field (ties share it), and `clean` whether they wear the clean
 *              check (isClean: the multiplier's clean side, under the limit,
 *              with `roundsCompleted` at MIN_RACES or more).
 *              `path` starts at the driver's first session
 *              and has an entry for every session since, sat out or not;
 *              `earned` is what the session paid them, `finish` where they
 *              finished its race (the feature, else the heat; null when they
 *              did not race), and `stake` their stake after it, the multiplier
 *              as it stood then, `ipc` their rate after it, `raceIpc` their
 *              rate in that session alone (null when they did not race it, or
 *              its layout has no corner count), and `pos` their
 *              place in the standings after it (the order `drivers` is
 *              in); `change` is the move in stake (percentage points) since
 *              the previous session, null for a driver's debut, and
 *              `posChange` the places gained since it (negative for lost).
 */
// `kindOf` names a session that is not one of the season's rounds: 'single'
// or 'special' (see ../results.js); a round is 'league'.
export function foldStake(docs, { isRound = (d) => d.round != null, multiplier = () => 1, kindOf = () => 'single', history = [] } = {}) {
  const byDriver = new Map();
  // Every race each driver completed a lap of, oldest first: { id, incidents,
  // corners } per event (corners being laps × the layout's counted corners
  // per lap; null without a count, and null for a race outside the season,
  // which counts as run but feeds no rate).
  const racesOf = new Map();
  // How many rounds of the season's championship each driver completed a
  // lap of: the clean check's own gate, window or no window.
  const roundsCompleted = new Map();
  const push = (map, key, v) => (map.get(key) ?? map.set(key, []).get(key)).push(v);
  // The club's last WINDOW_RACES races, as of the session being folded. A
  // driver's record is their races among them: all of them for the gate,
  // the season's own with a corner count for the rate.
  const window = [];
  const inWindow = (custId) => { const w = new Set(window); return (racesOf.get(custId) ?? []).filter((r) => w.has(r.id)); };
  const record = (custId) => { const rs = inWindow(custId); return { entered: rs.length, races: rs.filter((r) => r.corners != null) }; };
  const eligible = (custId) => inWindow(custId).length >= MIN_RACES;
  const steps = [];
  let pool = 0;
  const prior = new Set(history.map((d) => d._id));
  for (const d of [...docs, ...history].sort(byStart)) {
    // A session outside the season: only its races are recorded.
    const cpl = countedCorners(d.track);
    const rated = cpl != null && !prior.has(d._id);
    const note = (custId, run) => { if (run.laps > 0) push(racesOf, custId, { id: d._id, incidents: run.incidents, corners: rated ? run.laps * cpl : null }); };
    window.push(d._id);
    if (window.length > WINDOW_RACES) window.shift();
    if (prior.has(d._id)) {
      for (const [custId, run] of raceRuns(d)) note(custId, run);
      continue;
    }
    const own = d.round != null && isRound(d);
    const round = own ? d.round : null;
    const mult = own ? multiplier(d) ?? 1 : 1;
    const paid = new Map();
    const finishes = new Map();
    // The event as one race: incidents and laps across its heat and feature.
    const raced = new Map();
    for (const s of d.simsessions ?? []) {
      const isRace = s.kind === 'feature' || s.kind === 'sprint';
      for (const r of s.results ?? []) {
        let drv = byDriver.get(r.custId);
        if (!drv) {
          drv = { custId: r.custId, displayName: r.displayName, points: 0, stake: 0, change: null, ipcChange: null, posChange: null, path: [] };
          byDriver.set(r.custId, drv);
        }
        drv.displayName = r.displayName;
        paid.set(r.custId, (paid.get(r.custId) ?? 0) + (r.points?.total ?? 0) * mult);
        if (isRace) {
          const run = raced.get(r.custId) ?? { incidents: 0, laps: 0 };
          run.incidents += r.incidents ?? 0;
          run.laps += r.lapsComplete ?? 0;
          raced.set(r.custId, run);
        }
        // The race result: the feature's finish, or the heat's when there was no feature.
        if (s.kind === 'feature' || (s.kind === 'sprint' && finishes.get(r.custId) == null)) finishes.set(r.custId, r.finish ?? null);
      }
    }
    for (const [custId, pts] of paid) {
      byDriver.get(custId).points += pts;
      pool += pts;
    }
    // A race the driver completed no laps of is not on their record.
    for (const [custId, run] of raced) {
      note(custId, run);
      if (own && run.laps > 0) roundsCompleted.set(custId, (roundsCompleted.get(custId) ?? 0) + 1);
    }
    const step = {
      id: d._id, seriesSlug: d.seriesSlug ?? null, round, title: d.title ?? null, kind: own ? 'league' : kindOf(d),
      track: d.track?.name ?? null, config: d.track?.config ?? null, date: d.startTime ?? null, pool,
    };
    steps.push(step);
    // Stake after this session: points × the multiplier as it stands now, as
    // a share of that across the whole field, provisional drivers included
    // (a driver under MIN_RACES of the window's races holds theirs
    // provisionally). Everyone seen so far gets a point on this step: a
    // driver who sat it out still moves, since the pool (and the field's
    // multipliers) changed around them.
    const { byDriver: mults } = multipliers([...byDriver.values()].map((drv) => ({ custId: drv.custId, ...record(drv.custId) })));
    let adjustedPool = 0;
    for (const drv of byDriver.values()) adjustedPool += drv.points * mults.get(drv.custId).multiplier;
    for (const drv of byDriver.values()) {
      const m = mults.get(drv.custId);
      drv.eligible = eligible(drv.custId);
      const stake = pct(drv.points * m.multiplier, adjustedPool);
      const prev = drv.path.at(-1);
      const run = raced.get(drv.custId);
      const raceIpc = run && run.laps > 0 && cpl != null ? run.incidents / (run.laps * cpl) : null;
      drv.path.push({ id: step.id, points: drv.points, stake, earned: paid.get(drv.custId) ?? 0, finish: finishes.get(drv.custId) ?? null, ipc: m.ipc, raceIpc, pos: null });
      drv.stake = stake;
      drv.change = prev ? round1(stake - prev.stake) : null;
      // The move in the rate since the session before (unrounded; null until
      // there are two rates to compare). Down is cleaner.
      drv.ipcChange = prev && prev.ipc != null && m.ipc != null ? m.ipc - prev.ipc : null;
      drv.ipc = m.ipc;
      drv.multiplier = m.multiplier;
      drv.fixed = m.fixed;
    }
    // The standings after this session, in the order the page lists them.
    [...byDriver.values()].sort(byStake).forEach((drv, i) => {
      const now = drv.path.at(-1), before = drv.path.at(-2);
      now.pos = i + 1;
      drv.posChange = before ? before.pos - now.pos : null;
    });
  }

  const drivers = [...byDriver.values()]
    .map((drv) => ({
      ...drv, races: drv.path.filter((p) => p.finish != null || p.earned > 0).length, roundsCompleted: roundsCompleted.get(drv.custId) ?? 0,
      history: record(drv.custId).races.length, entered: record(drv.custId).entered, cleanest: false,
    }))
    .map((drv) => ({ ...drv, clean: isClean(drv) }))
    .sort(byStake);
  // The honour: the cleanest calculated rate, if it beats the median
  // (multiplier above 1).
  const rated = drivers.filter((d) => !d.fixed && d.multiplier > 1);
  const best = Math.min(...rated.map((d) => d.ipc));
  for (const d of rated) if (d.ipc === best) d.cleanest = true;
  return { steps, pool, drivers };
}

/**
 * The drivers who wear the clean check in a season (see isClean), as custIds,
 * for the pages that name drivers without showing their stake. The season is
 * named as computeStake takes it; none, or a season with nothing filed, gives
 * an empty list.
 */
export async function cleanDriverIds({ seasonSlug = null, seriesSlug = null }) {
  if (!seasonSlug && !seriesSlug) return [];
  const { drivers } = await computeStake({ seasonSlug, seriesSlug });
  return drivers.filter((d) => d.clean).map((d) => d.custId);
}

/**
 * Stake for a season, named by `seasonSlug`, or by `seriesSlug` as the season
 * that championship belongs to. The chart's axis comes alongside: every event
 * that has run, in order, then the scheduled rounds of the season's
 * championship still to come. `axis` items are steps plus { run }, a round
 * still to come having run: false. A season with nothing filed folds to
 * nothing; no season at all gives season: null.
 */
export async function computeStake({ seasonSlug = null, seriesSlug = null }) {
  const [{ docs: all }, championships, seasons] = await Promise.all([snapshot(), listSeries(), listSeasons()]);
  if (!seasonSlug && seriesSlug) seasonSlug = championships.find((c) => c.slug === seriesSlug)?.season ?? null;
  const season = seasonSlug ? seasons.find((s) => s.slug === seasonSlug) ?? null : null;
  if (!season) return { season: null, series: [], steps: [], pool: 0, drivers: [], axis: [] };

  const docs = all.filter((d) => d.stakeSeason === seasonSlug);
  // Every other event on file, for the drivers' incident records, up to the
  // moment the season closed (the next season's start). A race run after
  // that belongs to a later season's window: it must not move a closed
  // season's figures, or a driver who was provisional when the season ended
  // would read as needing no more races.
  const closes = seasons.map((s) => new Date(s.startsAt)).filter((t) => t > new Date(season.startsAt)).sort((a, b) => a - b)[0] ?? null;
  const history = all.filter((d) => d.stakeSeason !== seasonSlug && (!closes || !(new Date(d.startTime ?? 0) >= closes)));
  const own = championships.filter((c) => c.season === seasonSlug);
  const bySlug = new Map(championships.map((c) => [c.slug, c]));
  const ownSlugs = new Set(own.map((x) => x.slug));
  const multiplierOf = (d) => (bySlug.get(d.seriesSlug)?.schedule ?? []).find((r) => r.round === d.round)?.multiplier ?? 1;

  const out = foldStake(docs, {
    isRound: (d) => ownSlugs.has(d.seriesSlug), multiplier: multiplierOf,
    kindOf: (d) => (resolveEventType(d.eventType).category === 'special' ? 'special' : 'single'),
    history,
  });
  const nameOf = (slug) => (slug ? bySlug.get(slug)?.name ?? slug : null);
  for (const st of out.steps) st.seriesName = nameOf(st.seriesSlug);

  // Rounds of the season's championship still to come, after everything that has run.
  const run = new Set(out.steps.filter((st) => st.round != null).map((st) => `${st.seriesSlug}:${st.round}`));
  const upcoming = own.flatMap((x) => (x.schedule ?? [])
    .filter((r) => !run.has(`${x.slug}:${r.round}`))
    .map((r) => ({ id: `${x.slug}:round:${r.round}`, seriesSlug: x.slug, seriesName: x.name, round: r.round, title: null, track: r.track ?? null, config: null, date: r.date ?? null, pool: null, run: false })));
  out.axis = [...out.steps.map((st) => ({ ...st, run: true })), ...upcoming];
  return { season: publicSeason(season), series: own.map(publicSeries), ...out };
}

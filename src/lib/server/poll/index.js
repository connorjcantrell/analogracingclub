// Polls: a named decision the club puts to its drivers. Each driver places
// their stake points on the poll's options, and one or more options win.
//
// In the graph:
//
//   graph/polls         every poll's definition and its options
//   graph/poll/<slug>   for one poll: the stake points each driver holds in
//                       it, and the ballots saved
//
// The tally and the winners are worked out from those and stored nowhere
// (the arithmetic is in ./tally.js). What is stored about a person is only
// their driver and their points: accounts stay in the accounts file.
//
// Concepts (the club's vocabulary in Rune, https://analogracingclub.com/concept/<slug>):
//   poll, car-poll, track-poll, schedule-poll, follow-on-poll, shortlist,
//   poll-option, ballot, allocation, tally, tie-break, poll-winner,
//   winner-count, poll-status, poll-window, stake-points, polls-page.
//
// Three kinds of poll:
//
//   car poll        https://analogracingclub.com/concept/car-poll
//                   its options are car series
//   track poll      https://analogracingclub.com/concept/track-poll
//                   its options are tracks
//   schedule poll   https://analogracingclub.com/concept/schedule-poll
//                   a track poll linked to one or more rounds of one
//                   championship's schedule: linked to one round, its top
//                   track wins it; linked to several, its top tracks (as
//                   many as rounds) win, and not their order
//
// A follow-on poll (https://analogracingclub.com/concept/follow-on-poll) is
// made after another poll has closed. Its options are that poll's winners
// (its shortlist, https://analogracingclub.com/concept/shortlist) and its
// winner count is its own: a car poll closes with four series winning, and
// a follow-on poll between those four with one winner leaves one. It starts
// from zero, with its own ballots, and every driver holds their full stake
// points in it (https://analogracingclub.com/concept/stake-points) again.
// A championship's schedule is decided the same way, in sequence: two
// schedule polls held together for its first and last rounds, then a third
// for the rounds between once those have closed.
//
// The admin decides. A poll's name, window, winner count and options can be
// changed at any time, and each change says what followed from it. What is
// refused is only what cannot be carried out: a poll with no name or fewer
// than two options, a window that closes before it opens, a follow-on poll
// that would open before the poll it follows on from has closed, or a round that another poll
// of the same championship already decides.
import { graph, rewrite } from '../graph/index.js';
import { graphs, ids, arc, con, index, triple, ref, int, str, dateTime, tail, RDF_TYPE, RDFS_LABEL } from '../graph/terms.js';
import { loadClub, slugify, SLUG_RE } from '../club/index.js';
import { updateChampionship } from '../club/championships.js';
import { computeStake } from '../stake/index.js';
import { listSeasons } from '../season.js';
import { pickStakeSeason } from '../home.js';
import { clubTime } from '../../format.js';
import { POLL_KINDS, optionsAre, shareStakePoints, pollStatus, roundsOf, cleanAllocations, placedOf, tally, winnersOf, placeTogether, trackKey } from './tally.js';
import { trackResolver } from '../catalog/index.js';

export { POLL_KINDS };

const KIND_CLASSES = { 'car-poll': ['Poll', 'CarPoll'], 'track-poll': ['Poll', 'TrackPoll'], 'schedule-poll': ['Poll', 'TrackPoll', 'SchedulePoll'] };
const KINDS = Object.values(POLL_KINDS);
const isSchedule = (p) => p.kind === POLL_KINDS.schedule;
const RDFS_COMMENT = 'http://www.w3.org/2000/01/rdf-schema#comment';
/** A poll's note, as it may be kept: one short paragraph, or null for none. */
const NOTE_MAX = 280;
function cleanNote(raw) {
  const note = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (note.length > NOTE_MAX) throw new Error(`a poll's note can be at most ${NOTE_MAX} characters`);
  return note || null;
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The clock. Tests move it; the site never does.
let clock = () => new Date();
export const useClock = (fn) => { clock = fn ?? (() => new Date()); };
export const now = () => clock();

// --- triples -------------------------------------------------------------

export function pollTriples(p) {
  const P = ids.poll(p.slug);
  const out = [
    ...KIND_CLASSES[p.kind].map((cls) => triple(P, RDF_TYPE, ref(arc(cls)))),
    triple(P, RDFS_LABEL, str(p.name)),
    triple(P, arc('createdAt'), dateTime(p.createdAt)),
    triple(P, arc('winnerCount'), int(p.winnerCount)),
    triple(P, arc('stakeSeason'), ref(ids.season(p.stakeSeason))), triple(P, arc('stakePointsTotal'), int(p.stakePointsTotal)),
  ];
  // The admin's note for this poll, shown under it on its page.
  if (p.note) out.push(triple(P, RDFS_COMMENT, str(p.note)));
  // A poll with no window has not been started.
  if (p.opensAt && p.closesAt) out.push(triple(P, arc('opensAt'), dateTime(p.opensAt)), triple(P, arc('closesAt'), dateTime(p.closesAt)));
  if (p.shortlistOf) out.push(triple(P, arc('shortlistOf'), ref(ids.poll(p.shortlistOf))));
  if (isSchedule(p)) {
    out.push(triple(P, arc('championship'), ref(ids.championship(p.championship))), triple(P, arc('roundCount'), int(p.roundCount)));
    for (const r of p.rounds) out.push(triple(P, arc('decidesRound'), int(r)));
  }
  for (const o of p.options ?? []) {
    const O = ids.pollOption(p.slug, o.key);
    out.push(triple(O, RDF_TYPE, ref(arc('PollOption'))), triple(O, arc('poll'), ref(P)), triple(O, RDFS_LABEL, str(o.label)), triple(O, arc('optionOrder'), int(o.order)));
  }
  return out;
}

/** What the drivers of one poll hold and have placed, as triples for its own graph. */
export function ballotTriples(slug, { holdings, ballots }) {
  const P = ids.poll(slug);
  const out = [];
  for (const [custId, points] of holdings) {
    const H = ids.holding(slug, custId);
    out.push(triple(H, RDF_TYPE, ref(arc('StakePointsHolding'))), triple(H, arc('poll'), ref(P)), triple(H, arc('driver'), ref(ids.driver(custId))), triple(H, arc('stakePoints'), int(points)));
  }
  for (const [custId, b] of ballots) {
    const B = ids.ballot(slug, custId);
    out.push(triple(B, RDF_TYPE, ref(arc('Ballot'))), triple(B, arc('poll'), ref(P)), triple(B, arc('driver'), ref(ids.driver(custId))), triple(B, arc('savedAt'), dateTime(b.savedAt)));
    for (const [key, points] of Object.entries(b.allocations)) {
      const A = ids.allocation(slug, custId, key);
      out.push(triple(A, RDF_TYPE, ref(arc('Allocation'))), triple(A, arc('ballot'), ref(B)), triple(A, arc('option'), ref(ids.pollOption(slug, key))), triple(A, arc('stakePoints'), int(points)));
    }
  }
  return out;
}

// --- reading -------------------------------------------------------------

// A stored moment as an ISO string in one form. Fluree gives a dateTime back
// in its own canonical form (no ".000" on a whole second), so the moments
// read here are always written the same way whatever stored them.
const moment = (v) => (v ? new Date(v).toISOString() : null);

/** Every poll in the polls graph as a plain object, oldest first. Pure. */
export function readPolls(triples) {
  const g = index(triples);
  return g.typed(arc('Poll')).map((P) => {
    const types = new Set(g.links(P, RDF_TYPE));
    const kind = types.has(arc('SchedulePoll')) ? POLL_KINDS.schedule : types.has(arc('CarPoll')) ? POLL_KINDS.car : POLL_KINDS.track;
    return {
      slug: tail(P), name: g.text(P, RDFS_LABEL), kind, note: g.text(P, RDFS_COMMENT) ?? null,
      opensAt: moment(g.text(P, arc('opensAt'))), closesAt: moment(g.text(P, arc('closesAt'))), createdAt: moment(g.text(P, arc('createdAt'))),
      winnerCount: g.number(P, arc('winnerCount')) ?? 1,
      stakeSeason: tail(g.link(P, arc('stakeSeason'))) || null, stakePointsTotal: g.number(P, arc('stakePointsTotal')) ?? 100,
      shortlistOf: tail(g.link(P, arc('shortlistOf'))) || null,
      championship: tail(g.link(P, arc('championship'))) || null,
      rounds: g.all(P, arc('decidesRound')).map((o) => Number(o.value)).sort((a, b) => a - b),
      roundCount: g.number(P, arc('roundCount')),
      options: g.subjects(arc('poll'), P).filter((O) => g.links(O, RDF_TYPE).includes(arc('PollOption')))
        .map((O) => ({ key: tail(O), label: g.text(O, RDFS_LABEL), order: g.number(O, arc('optionOrder')) ?? 0 })).sort((a, b) => a.order - b.order),
    };
  }).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.slug.localeCompare(b.slug));
}

/** One poll's own graph: { holdings: Map custId → points, ballots: Map custId → { savedAt, allocations } }. Pure. */
export function readBallots(triples) {
  const g = index(triples);
  const custOf = (s) => Number(tail(g.link(s, arc('driver'))));
  const holdings = new Map(g.typed(arc('StakePointsHolding')).map((H) => [custOf(H), g.number(H, arc('stakePoints')) ?? 0]));
  const ballots = new Map();
  for (const B of g.typed(arc('Ballot'))) {
    const allocations = {};
    for (const A of g.subjects(arc('ballot'), B)) allocations[tail(g.link(A, arc('option')))] = g.number(A, arc('stakePoints')) ?? 0;
    ballots.set(custOf(B), { savedAt: moment(g.text(B, arc('savedAt'))), allocations });
  }
  return { holdings, ballots };
}

// Everything the polls pages need from the graph, read once per change (the
// ledger's transaction number moves on every commit).
let cached = null;
async function load() {
  const g = graph();
  const version = await g.version();
  if (cached && cached.graph === g && cached.version === version) return cached.value;
  const [pollTriplesNow, driverTriples] = await Promise.all([g.getGraph(graphs.polls), g.getGraph(graphs.drivers)]);
  const polls = readPolls(pollTriplesNow);
  const papers = new Map(await Promise.all(polls.map(async (p) => [p.slug, readBallots(await g.getGraph(graphs.poll(p.slug)))])));
  const d = index(driverTriples);
  const names = new Map(d.typed(arc('Driver')).map((D) => [d.number(D, arc('iracingCustomerId')), d.text(D, arc('driverName'))]));
  const value = { polls, papers, names };
  cached = { graph: g, version, value };
  return value;
}
/** Forget what was read (tests swap graphs under it). */
export const forgetPolls = () => { cached = null; };

export const loadPolls = async () => readPolls(await graph().getGraph(graphs.polls));

// --- working out ---------------------------------------------------------

/**
 * Every poll worked out as it stands at `at` (poll status, https://analogracingclub.com/concept/poll-status):
 * its status, its options (a
 * shortlist poll's are the winners of the poll it names), the tally, and for
 * a closed poll its winners. Pure.
 *
 * Polls are taken in the order they close, so a poll's shortlist is known
 * before the poll that uses it, and schedule polls of one championship that
 * closed at the same moment are placed together under the no-repeat rule.
 * Returns a Map of slug → view, in the order the polls were created.
 */
export function workOut(polls, papers, at = new Date(), trackOf = null) {
  const views = new Map();
  const taken = new Map(); // championship → Map of track key → { round, poll }
  const empty = { holdings: new Map(), ballots: new Map() };
  // A poll that has not been started has no closing time, and comes last.
  const closeTime = (p) => (p.closesAt ? new Date(p.closesAt).getTime() : Infinity);
  const byClose = [...polls].sort((a, b) => closeTime(a) - closeTime(b) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  let i = 0;
  while (i < byClose.length) {
    const t = closeTime(byClose[i]);
    const together = [];
    for (; i < byClose.length && closeTime(byClose[i]) === t; i += 1) together.push(byClose[i]);
    for (const p of together) {
      const paper = papers.get(p.slug) ?? empty;
      let status = pollStatus(p, at);
      let options = p.options;
      if (p.shortlistOf) {
        const source = views.get(p.shortlistOf);
        const known = source?.status === 'closed';
        options = known ? source.winners.map((w, n) => ({ key: w.key, label: w.label, order: n + 1 })) : [];
        // A follow-on poll is made after the poll it follows has closed. One whose source is not
        // closed (a source reopened since) has no options and cannot be voted on yet.
        if (!known && status !== 'closed') status = 'not-started';
      }
      // Which track each option is, where the options are tracks (see the no-repeat rule).
      if (trackOf && p.kind !== POLL_KINDS.car) options = options.map((o) => ({ ...o, track: trackOf(o.label) }));
      // A track elected for this championship by a poll that closed before
      // this one is no longer an option here, in any layout: it is removed,
      // and points that were on it are back with their drivers.
      let removed = [];
      const elected = isSchedule(p) ? taken.get(p.championship) : null;
      if (elected?.size) {
        removed = options.filter((o) => elected.has(trackKey(o))).map((o) => ({ key: o.key, label: o.label, ...elected.get(trackKey(o)) }));
        options = options.filter((o) => !elected.has(trackKey(o)));
      }
      const ranked = tally(options, paper.ballots.values());
      views.set(p.slug, {
        ...p, status, options, removed, ranked, holdings: paper.holdings, ballots: paper.ballots,
        winners: status === 'closed' && !isSchedule(p) ? winnersOf(ranked, p.winnerCount) : [],
        passed: [], open: [],
      });
    }
    // Closed schedule polls of this moment, championship by championship.
    const closed = together.map((p) => views.get(p.slug)).filter((v) => v.status === 'closed' && isSchedule(v));
    for (const championship of new Set(closed.map((v) => v.championship))) {
      const placedFor = taken.get(championship) ?? taken.set(championship, new Map()).get(championship);
      const placement = placeTogether(closed.filter((v) => v.championship === championship), placedFor);
      for (const [slug, { placed, passed, open }] of placement) Object.assign(views.get(slug), { winners: placed, passed, open });
    }
  }
  return new Map(polls.map((p) => [p.slug, views.get(p.slug)]));
}

/** Every poll worked out as it stands now. */
export async function pollViews({ at = now() } = {}) {
  const trackOf = await trackResolver();
  const { polls, papers, names } = await load();
  return { views: workOut(polls, papers, at, trackOf), names };
}

// --- what the pages show -------------------------------------------------

const row = (r) => ({ key: r.key, label: r.label, points: r.points, supporters: r.supporters });

/**
 * The polls as one account may see them, newest first.
 *
 * Everyone sees a poll's name, window, options, how many ballots are in and,
 * from the moment it opens, the tally as it stands (`standing`). The result
 * (the winners, and for schedule polls the rounds they fill) is shown once
 * the poll has closed. A driver sees what they hold and have placed (`mine`).
 * The admin also sees every driver's ballot (`admin`).
 */
export async function pollsFor({ account = null, admin = false, at = now() } = {}) {
  const [{ views, names }, club] = await Promise.all([pollViews({ at }), loadClub()]);
  const seasonName = (slug) => club.seasons.find((s) => s.slug === slug)?.name ?? slug;
  const championshipName = (slug) => club.championships.find((c) => c.slug === slug)?.name ?? slug;
  const custId = account?.driverId ?? null;
  const feedOf = new Map([...views.values()].filter((v) => v.shortlistOf).map((v) => [v.shortlistOf, v]));
  const out = [];
  for (const v of views.values()) {
    const closed = v.status === 'closed';
    // Only points on what is still an option count: a track elected elsewhere takes its option with it.
    const optionKeys = new Set(v.options.map((o) => o.key));
    const onOptions = (allocations) => Object.fromEntries(Object.entries(allocations ?? {}).filter(([key]) => optionKeys.has(key)));
    const counted = [...v.ballots.values()].map((b) => onOptions(b.allocations)).filter((a) => Object.keys(a).length);
    const placedAll = counted.reduce((a, allocations) => a + placedOf(allocations), 0);
    const held = [...v.holdings.values()].reduce((a, n) => a + n, 0);
    const view = {
      slug: v.slug, name: v.name, note: v.note ?? null, kind: v.kind, status: v.status, opensAt: v.opensAt, closesAt: v.closesAt,
      winnerCount: v.winnerCount, stakeSeason: { slug: v.stakeSeason, name: seasonName(v.stakeSeason) }, stakePointsTotal: v.stakePointsTotal,
      shortlistOf: v.shortlistOf ? { slug: v.shortlistOf, name: views.get(v.shortlistOf)?.name ?? v.shortlistOf, closed: views.get(v.shortlistOf)?.status === 'closed' } : null,
      // The follow-on poll made from this poll's winners, when there is one.
      followedBy: feedOf.has(v.slug) ? { slug: feedOf.get(v.slug).slug, name: feedOf.get(v.slug).name } : null,
      championship: v.championship ? { slug: v.championship, name: championshipName(v.championship) } : null,
      rounds: v.rounds, roundCount: v.roundCount,
      options: v.options.map((o) => ({ key: o.key, label: o.label, track: o.track ?? null })),
      // Tracks that were options and are not any more: elected for this championship by a poll that closed earlier.
      removed: v.removed.map((x) => ({ key: x.key, label: x.label, round: x.round, as: x.as, poll: views.get(x.poll)?.name ?? x.poll })),
      ballots: counted.length, holders: v.holdings.size, held, placed: placedAll,
      // Schedule polls of one championship that share a window are shown side by side.
      group: isSchedule(v) && v.closesAt ? `${v.championship}|${v.opensAt}|${v.closesAt}` : null,
      // The tally as it stands, for everyone, from the moment the poll opens:
      // drivers see which options lead while they place their points. Who
      // placed what stays the admin's (below). Before a poll opens there is
      // nothing to count.
      standing: v.status === 'open' || closed ? v.ranked.map(row) : null,
      result: closed ? {
        tally: v.ranked.map(row),
        winners: v.winners.map((w) => ({ key: w.key, label: w.label, points: w.points, round: w.round ?? null })),
        passed: v.passed.map((x) => ({ key: x.key, label: x.label, points: x.points, round: x.round, as: x.as, poll: views.get(x.poll)?.name ?? x.poll, here: x.poll === v.slug })),
        open: v.open,
      } : null,
      mine: null, admin: null,
    };
    if (custId != null) {
      const points = v.holdings.get(custId) ?? 0;
      const allocations = onOptions(v.ballots.get(custId)?.allocations);
      view.mine = { points, allocations, placed: placedOf(allocations), savedAt: v.ballots.get(custId)?.savedAt ?? null };
    }
    if (admin) {
      view.admin = {
        tally: v.ranked.map(row),
        drivers: [...v.holdings].map(([id, points]) => {
          const b = v.ballots.get(id);
          return { custId: id, displayName: names.get(id) ?? String(id), points, placed: placedOf(b?.allocations), allocations: b?.allocations ?? null, savedAt: b?.savedAt ?? null };
        }).sort((a, b) => b.points - a.points || String(a.displayName).localeCompare(String(b.displayName))),
      };
    }
    out.push(view);
  }
  return out.reverse();
}

// --- what the admin does -------------------------------------------------

// A moment as the admin gave it: an ISO instant, or a wall-clock value from a
// date and time picker, which is on the club's clock (see ../../format.js).
function when(raw, what) {
  if (raw instanceof Date) return raw;
  const s = String(raw ?? '').trim();
  const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? clubTime(s) : new Date(s);
  if (!s || !d || Number.isNaN(d.getTime())) throw new Error(`say when the poll ${what}`);
  return d;
}

function cleanOptions(list) {
  if (!Array.isArray(list)) throw new Error('options must be a list');
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const label = String(raw?.label ?? raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
    if (!label) continue;
    const key = slugify(label);
    if (!key) throw new Error(`the option "${label}" needs a letter or a digit`);
    if (seen.has(key)) throw new Error(`the option "${label}" is listed twice`);
    seen.add(key);
    out.push({ key, label, order: out.length + 1 });
  }
  if (out.length < 2) throw new Error('a poll needs at least two options');
  return out;
}

const wholeFrom1 = (raw, what, max = 100000) => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`${what} must be a whole number, 1 or more`);
  return n;
};

// A poll that takes a shortlist cannot open before the poll that gives it has closed.
function checkAfter(opensAt, source) {
  if (!source.closesAt) throw new Error(`this poll takes its options from ${source.name}, which has not been started`);
  if (new Date(opensAt) < new Date(source.closesAt)) throw new Error(`this poll takes its options from ${source.name}, so it cannot open before that poll closes`);
}

/** The stake points each driver holds, from a season's stake as it stands now. */
export async function stakePointsFrom(seasonSlug, total) {
  const st = await computeStake({ seasonSlug });
  return shareStakePoints(st.drivers.map((d) => ({ custId: d.custId, weight: d.eligible ? d.points * d.multiplier : 0 })), total);
}

const writePaper = (slug, paper) => graph().putGraph(graphs.poll(slug), ballotTriples(slug, paper));
const editPaper = (slug, change) => rewrite(graphs.poll(slug), (before) => ballotTriples(slug, change(readBallots(before))));
const replacePoll = (p) => rewrite(graphs.polls, (before) => {
  const P = ids.poll(p.slug);
  return [...before.filter((t) => t.s !== P && !t.s.startsWith(`${P}/`)), ...pollTriples(p)];
});

/**
 * Create a poll, as the admin page asks for it:
 *   { kind, name, note?, slug?, opensAt?, closesAt, winnerCount?, options? | shortlistOf?,
 *     stakeSeason?, stakePointsTotal?, championship?, rounds?, roundCount? }
 *
 * A follow-on poll (https://analogracingclub.com/concept/follow-on-poll) names
 * `shortlistOf`, a poll that has closed: its options are that poll's winners,
 * and its `winnerCount` is its own, fewer than the poll it follows had.
 *
 * A schedule poll (https://analogracingclub.com/concept/schedule-poll) names a
 * championship and the rounds of its schedule the poll is linked to. With one
 * round its top track wins it; with several, its top tracks (as many as
 * rounds) win and the admin says afterwards which round each takes.
 * `roundCount` is how many rounds the championship is to specify (by default
 * what its schedule has now, or the highest round voted on). A championship
 * is decided with a poll for its first round and one for its last, made
 * together, then one for the rounds between.
 *
 * Every driver's stake points are taken from the season's stake as it stands
 * now (the season running now unless `stakeSeason` names another), and are
 * the poll's own: see https://analogracingclub.com/concept/stake-points.
 * Returns { polls: [slug], notes: [text] }.
 */
export async function createPoll(input = {}) {
  const at = now();
  const kind = String(input.kind ?? '');
  if (!KINDS.includes(kind)) throw new Error('say what kind of poll this is: a car poll, a track poll or a schedule poll');
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!name) throw new Error('name the poll');
  const base = input.slug ? String(input.slug).trim() : slugify(name);
  if (!SLUG_RE.test(base)) throw new Error('the name needs a letter or a digit');
  // Every poll says when it closes; it opens now unless told otherwise.
  const opensAt = input.opensAt ? when(input.opensAt, 'opens') : at;
  const closesAt = when(input.closesAt, 'closes');
  if (!(closesAt > opensAt)) throw new Error('a poll closes after it opens');

  const [club, existing, seasons] = await Promise.all([loadClub(), loadPolls(), listSeasons()]);
  const season = input.stakeSeason ? seasons.find((s) => s.slug === input.stakeSeason) : pickStakeSeason(seasons, at);
  if (!season) throw new Error(input.stakeSeason ? 'season not found' : "create a season first: a poll takes its stake points from a season's stake");
  const stakePointsTotal = input.stakePointsTotal == null || input.stakePointsTotal === '' ? 100 : wholeFrom1(input.stakePointsTotal, 'the stake points to share');

  let options = [];
  let shortlistOf = null;
  if (input.shortlistOf) {
    const source = existing.find((p) => p.slug === input.shortlistOf);
    if (!source) throw new Error('the poll to take the shortlist from was not found');
    if (optionsAre(source.kind) !== optionsAre(kind)) throw new Error(`${source.name} chooses ${optionsAre(source.kind)}, so its shortlist cannot be the options of a poll that chooses ${optionsAre(kind)}`);
    // A follow-on poll is made once the poll it follows has closed.
    if (pollStatus(source, at) !== 'closed') throw new Error(`${source.name} has not closed yet: a follow-on poll is made once it has`);
    checkAfter(opensAt, source);
    if (kind !== POLL_KINDS.schedule) {
      const had = source.kind === POLL_KINDS.schedule ? source.rounds.length : source.winnerCount;
      const winners = input.winnerCount == null || input.winnerCount === '' ? 1 : wholeFrom1(input.winnerCount, 'the winner count', 200);
      if (winners >= had) throw new Error(`${source.name} selected ${plural(had, 'option')}, so a follow-on poll between them selects fewer than ${had}`);
    }
    shortlistOf = source.slug;
  } else options = cleanOptions(input.options ?? []);

  // The note given here goes on every poll this makes; each poll's can be changed afterwards.
  const common = { kind, note: cleanNote(input.note), opensAt, closesAt, createdAt: at, stakeSeason: season.slug, stakePointsTotal, shortlistOf, options, championship: null, rounds: [], roundCount: null };
  let plans;
  if (kind === POLL_KINDS.schedule) {
    const championship = club.championships.find((c) => c.slug === input.championship);
    if (!championship) throw new Error('choose the championship whose schedule this poll decides');
    const rounds = roundsOf(input.rounds);
    if (!rounds.length) throw new Error('say which rounds are being voted on');
    const last = rounds.at(-1);
    const roundCount = input.roundCount == null || input.roundCount === '' ? Math.max(championship.schedule.length, last) : wholeFrom1(input.roundCount, 'the round count', 200);
    if (last > roundCount) throw new Error(`round ${last} is beyond a championship of ${plural(roundCount, 'round')}`);
    for (const other of existing.filter((p) => isSchedule(p) && p.championship === championship.slug)) {
      const clash = rounds.find((r) => other.rounds.includes(r));
      if (clash != null) throw new Error(`round ${clash} of ${championship.name} is already decided by the poll ${other.name}`);
    }
    const each = { ...common, championship: championship.slug, roundCount };
    plans = [{ ...each, slug: base, name, rounds, winnerCount: rounds.length }];
  } else {
    const winnerCount = input.winnerCount == null || input.winnerCount === '' ? 1 : wholeFrom1(input.winnerCount, 'the winner count', 200);
    plans = [{ ...common, slug: base, name, winnerCount }];
  }
  for (const p of plans) if (existing.some((x) => x.slug === p.slug)) throw new Error(`a poll with the slug ${p.slug} already exists; give this one another name`);

  const holdings = await stakePointsFrom(season.slug, stakePointsTotal);
  for (const p of plans) await writePaper(p.slug, { holdings, ballots: new Map() });
  await rewrite(graphs.polls, (before) => [...before, ...plans.flatMap(pollTriples)]);

  const notes = [];
  if (!holdings.size) notes.push(`No driver holds stake in ${season.name} yet, so nobody has stake points in ${plans.length === 1 ? 'this poll' : 'these polls'}. Take the stake points again once they do.`);
  else notes.push(`${plural(holdings.size, 'driver')} share ${plural(stakePointsTotal, 'stake point')} from ${season.name}'s stake${plans.length > 1 ? ' in each poll' : ''}.`);
  return { polls: plans.map((p) => p.slug), notes };
}

/**
 * Change a poll: { name?, opensAt?, closesAt?, winnerCount?, options? }. Only
 * what is given changes. Removing an option takes the points placed on it off
 * every ballot, and those points are back with their drivers. Returns
 * { poll, notes }.
 */
export async function updatePoll(slug, patch = {}) {
  const existing = await loadPolls();
  const cur = existing.find((p) => p.slug === slug);
  if (!cur) throw new Error('poll not found');
  const next = { ...cur };
  const notes = [];
  if (patch.name != null) {
    const name = String(patch.name).trim().replace(/\s+/g, ' ').slice(0, 120);
    if (!name) throw new Error('name the poll');
    next.name = name;
  }
  // An empty note takes the note away.
  if (patch.note != null) next.note = cleanNote(patch.note);
  if (patch.opensAt != null && patch.opensAt !== '') next.opensAt = when(patch.opensAt, 'opens').toISOString();
  if (patch.closesAt != null && patch.closesAt !== '') next.closesAt = when(patch.closesAt, 'closes').toISOString();
  // Giving a poll that was not started a window starts it (or schedules it).
  if (Boolean(next.opensAt) !== Boolean(next.closesAt)) throw new Error(next.opensAt ? 'say when the poll closes' : 'say when the poll opens');
  if (next.closesAt && !(new Date(next.closesAt) > new Date(next.opensAt))) throw new Error('a poll closes after it opens');
  if (cur.shortlistOf && next.opensAt && next.opensAt !== cur.opensAt) {
    const source = existing.find((p) => p.slug === cur.shortlistOf);
    if (source) checkAfter(next.opensAt, source);
  }
  if (patch.winnerCount != null && !isSchedule(cur)) next.winnerCount = wholeFrom1(patch.winnerCount, 'the winner count', 200);
  if (patch.options != null) {
    if (cur.shortlistOf) throw new Error(`this poll's options are the shortlist from ${existing.find((p) => p.slug === cur.shortlistOf)?.name ?? cur.shortlistOf}, so it has none of its own to change`);
    next.options = cleanOptions(patch.options);
    const kept = new Set(next.options.map((o) => o.key));
    let touched = 0;
    await editPaper(slug, (paper) => {
      for (const [custId, b] of paper.ballots) {
        const before = Object.keys(b.allocations).length;
        b.allocations = Object.fromEntries(Object.entries(b.allocations).filter(([key]) => kept.has(key)));
        if (Object.keys(b.allocations).length !== before) touched += 1;
        if (!Object.keys(b.allocations).length) paper.ballots.delete(custId);
      }
      return paper;
    });
    if (touched) notes.push(`${plural(touched, 'ballot')} had points on an option that is gone. Those points are back with their drivers to place again.`);
  }
  await replacePoll(next);
  // A poll that takes its shortlist from this one waits if this one now closes after it opens.
  for (const other of existing.filter((p) => p.shortlistOf === slug)) {
    if (other.opensAt && next.closesAt && new Date(other.opensAt) < new Date(next.closesAt)) notes.push(`${other.name} takes its shortlist from this poll and was due to open first. It now waits until this poll closes.`);
  }
  return { poll: next, notes };
}

/**
 * Close a poll at this moment. Schedule polls of one championship that share
 * a window are decided together (the no-repeat rule weighs them against each
 * other), so closing one closes the others at the same moment and keeps them
 * together. Returns { closed: [slug], closesAt, notes }.
 */
export async function closeNow(slug) {
  const at = now();
  const existing = await loadPolls();
  const cur = existing.find((p) => p.slug === slug);
  if (!cur) throw new Error('poll not found');
  if (!cur.closesAt) throw new Error('this poll has not been started, so there is nothing to close');
  if (pollStatus(cur, at) === 'closed') throw new Error('this poll has already closed');
  const together = isSchedule(cur)
    ? existing.filter((p) => isSchedule(p) && p.championship === cur.championship && p.opensAt === cur.opensAt && p.closesAt === cur.closesAt)
    : [cur];
  const notes = [];
  for (const p of together) {
    const res = await updatePoll(p.slug, { closesAt: at });
    notes.push(...res.notes);
  }
  const others = together.filter((p) => p.slug !== slug);
  if (others.length) notes.unshift(`${others.map((p) => p.name).join(' and ')} shared its window and closed at the same moment, so the rounds are decided together.`);
  return { closed: together.map((p) => p.slug), closesAt: at.toISOString(), notes };
}

/** Delete a poll with its ballots. A poll another poll takes its shortlist from stays until that one is gone. */
export async function deletePoll(slug) {
  const existing = await loadPolls();
  if (!existing.some((p) => p.slug === slug)) throw new Error('poll not found');
  const user = existing.find((p) => p.shortlistOf === slug);
  if (user) throw new Error(`${user.name} takes its shortlist from this poll. Delete that poll first.`);
  const P = ids.poll(slug);
  await rewrite(graphs.polls, (before) => before.filter((t) => t.s !== P && !t.s.startsWith(`${P}/`)));
  await graph().putGraph(graphs.poll(slug), []);
  return { deleted: slug };
}

/**
 * Take a poll's stake points again from its season's stake as it stands now.
 * For a poll made before the season's last event was uploaded. A ballot that
 * places more than its driver now holds is removed, and the driver named, so
 * the admin can tell them to place their points again. A closed poll's
 * result stands: move its closing time first to open it again.
 */
export async function retakeStakePoints(slug) {
  const { views, names } = await pollViews();
  const v = views.get(slug);
  if (!v) throw new Error('poll not found');
  if (v.status === 'closed') throw new Error('this poll has closed and its result stands. Move its closing time to open it again first.');
  const holdings = await stakePointsFrom(v.stakeSeason, v.stakePointsTotal);
  const removed = [];
  await editPaper(slug, (paper) => {
    for (const [custId, b] of paper.ballots) {
      if (placedOf(b.allocations) > (holdings.get(custId) ?? 0)) { paper.ballots.delete(custId); removed.push(names.get(custId) ?? String(custId)); }
    }
    return { holdings, ballots: paper.ballots };
  });
  const notes = [`${plural(holdings.size, 'driver')} now share ${plural(v.stakePointsTotal, 'stake point')}.`];
  if (removed.length) notes.push(`${plural(removed.length, 'ballot')} placed more than its driver now holds and was removed: ${removed.join(', ')}.`);
  return { holders: holdings.size, removed, notes };
}

/**
 * Put a closed schedule poll's winners on its championship's schedule: each
 * winning track becomes the planned track of its round. The schedule is
 * lengthened to the poll's round count if it is shorter, and nothing else
 * about a round changes. Returns { championship, placed: [{ round, track }], open: [round], notes }.
 */
export async function putOnSchedule(slug, assign = null) {
  const { views } = await pollViews();
  const v = views.get(slug);
  if (!v) throw new Error('poll not found');
  if (!isSchedule(v)) throw new Error('only a schedule poll decides rounds of a schedule');
  if (v.status !== 'closed') throw new Error('this poll has not closed, so it has no winners yet');
  // A poll for several rounds elects its tracks and not their order: the
  // admin says which round each takes, `assign` being round → option key.
  let winners = v.winners;
  if (v.rounds.length > 1) {
    const given = Object.entries(assign ?? {}).filter(([, key]) => key != null && key !== '').map(([round, key]) => [Number(round), String(key)]);
    if (given.length !== v.winners.length) throw new Error(`say which round each of the ${plural(v.winners.length, 'elected track')} takes: this poll does not decide their order`);
    const seen = new Set();
    winners = given.map(([round, key]) => {
      const won = v.winners.find((w) => w.key === key);
      if (!v.rounds.includes(round)) throw new Error(`round ${round} is not one this poll decides`);
      if (!won) throw new Error(`"${key}" was not elected by this poll`);
      if (seen.has(key)) throw new Error(`${won.label} is given two rounds`);
      seen.add(key);
      return { ...won, round };
    }).sort((a, b) => a.round - b.round);
  }
  const club = await loadClub();
  const championship = club.championships.find((c) => c.slug === v.championship);
  if (!championship) throw new Error('the championship this poll decides no longer exists');
  const length = Math.max(championship.schedule.length, v.roundCount ?? 0, ...winners.map((w) => w.round));
  const schedule = Array.from({ length }, (_, n) => {
    const planned = championship.schedule.find((r) => r.round === n + 1) ?? {};
    const won = winners.find((w) => w.round === n + 1);
    return { track: won ? won.label : planned.track ?? null, date: planned.date ?? null, doublePoints: planned.doublePoints === true };
  });
  await updateChampionship(championship.slug, { schedule });
  const notes = [];
  if (length > championship.schedule.length) notes.push(`${championship.name} now specifies ${plural(length, 'round')}.`);
  if (v.open.length && v.rounds.length > 1) notes.push(`${plural(v.open.length, 'round')} of this poll's ${v.rounds.length} ${v.open.length === 1 ? 'has' : 'have'} no track: too few options held stake points.`);
  else if (v.open.length) notes.push(`No track won round${v.open.length === 1 ? '' : 's'} ${v.open.join(', ')}: too few options held stake points. ${v.open.length === 1 ? 'It is' : 'They are'} left as ${v.open.length === 1 ? 'it was' : 'they were'}.`);
  return { championship: championship.slug, placed: winners.map((w) => ({ round: w.round, track: w.label })), open: v.open, notes };
}

// --- what a driver does --------------------------------------------------

/**
 * Save one driver's ballot: `allocations` is option key → stake points.
 * Saving again replaces the ballot, and a ballot that places nothing is
 * withdrawn. Refused when the poll is not open, the driver holds no stake
 * points in it, or the ballot is not one the poll can take (see
 * cleanAllocations). Returns { points, placed, allocations, savedAt }.
 */
export async function saveBallot(slug, custId, allocations) {
  const at = now();
  const { views } = await pollViews({ at });
  const v = views.get(slug);
  if (!v) throw new Error('poll not found');
  if (v.status === 'not-started') throw new Error(v.shortlistOf ? `this poll follows on from ${views.get(v.shortlistOf)?.name ?? 'another poll'}, which has not closed` : 'this poll has not been started yet');
  if (v.status === 'scheduled') throw new Error('this poll has not opened yet');
  if (v.status === 'closed') throw new Error('this poll has closed');
  const driver = Number(custId);
  const points = v.holdings.get(driver) ?? 0;
  if (!points) throw new Error('you hold no stake points in this poll');
  // A page left open may still hold points on a track that has since been
  // elected elsewhere and removed from this poll: those are let go, not refused.
  const gone = new Set(v.removed.map((x) => x.key));
  const still = allocations && typeof allocations === 'object' && !Array.isArray(allocations) ? Object.fromEntries(Object.entries(allocations).filter(([key]) => !gone.has(key))) : allocations;
  const clean = cleanAllocations(still, { options: v.options, points });
  const savedAt = at.toISOString();
  await editPaper(slug, (paper) => {
    if (Object.keys(clean).length) paper.ballots.set(driver, { savedAt, allocations: clean }); else paper.ballots.delete(driver);
    return paper;
  });
  return { points, placed: placedOf(clean), allocations: clean, savedAt };
}

import { collections } from '../db/index.js';
import { countedCorners, levelsBelowMedian } from '../../stake-rules.js';

// How a driver's counted total is derived from their per-round points. By
// default every round counts; a series with a `dropCount` discards each
// driver's lowest N rounds first (a "drop your worst rounds" championship).
// Dropping never leaves a driver with nothing: it only applies once they have
// run more rounds than the drop count. `eventType` is passed through as the
// hook for any future per-type rule.
export function standingsRuleFor({ dropCount = 0 } = {}) {
  return {
    // entries: [ [roundKey, points], ... ]. Returns { total, dropped } where
    // dropped is the round keys that did not count.
    apply(entries) {
      const dropped = dropCount > 0 && entries.length > dropCount
        ? [...entries].sort((a, b) => a[1] - b[1]).slice(0, dropCount).map(([k]) => k)
        : [];
      const drop = new Set(dropped);
      const total = entries.reduce((sum, [k, pts]) => sum + (drop.has(k) ? 0 : pts), 0);
      return { total, dropped };
    },
  };
}

// Series standings: fold every stored result into per-driver totals with a
// per-round breakdown. Sorted by total, then feature wins, sprint wins, poles.
// `starts` counts the rounds a driver appeared in; wins/top5/top10 are on each
// round's overall order. `incidents` is the driver's count across the
// championship's races, and `ipc` that over the corners they took (null
// without a corner count on file). `clean` is the championship's own
// clean-driving highlight: each driver's `ipc` against the field's median, as
// a results page paints a race (see levelsBelowMedian) — only the
// championship's races count, and nothing of stake (no window, no minimum).
export async function computeStandings(db, { seriesSlug }) {
  const { subsessions, series } = collections(db);
  const s = await series.findOne({ slug: seriesSlug });
  const docs = await subsessions.find({ seriesSlug }, { projection: { raw: 0 } }).toArray();
  // Per-round points multipliers (a double-points finale scores 2×).
  const multipliers = Object.fromEntries((s?.schedule ?? []).map((r) => [r.round, r.multiplier ?? 1]));
  const opts = {
    eventType: s?.eventType, multipliers, dropCount: s?.dropCount ?? 0,
    qualifyingPlaces: Object.keys(s?.pointsConfig?.qualifying?.base ?? {}).length,
  };
  const out = foldStandings(docs, opts);
  // Show every scheduled round (even ones not yet run), plus any extra rounds seen.
  const scheduled = (s?.schedule ?? []).map((r) => r.round);
  out.rounds = [...new Set([...scheduled, ...out.rounds])].sort((a, b) => a - b);

  // Movement since the previous round: re-fold the standings without the most
  // recent round and compare each driver's rank. Drivers not ranked before (or
  // when there is no prior round) get null — no arrow.
  const times = docs.map((d) => new Date(d.startTime ?? 0).getTime());
  const lastTime = times.length ? Math.max(...times) : null;
  const latestDoc = lastTime == null ? null : docs.find((d) => new Date(d.startTime ?? 0).getTime() === lastTime);
  const lastRound = latestDoc?.round ?? null;
  const priorDocs = lastRound == null ? [] : docs.filter((d) => (d.round ?? d._id) !== lastRound);
  const prior = priorDocs.length ? foldStandings(priorDocs, opts).standings : [];
  attachStandingsChanges(out.standings, prior);
  // The round these standings stand after: the most recent one run, with the
  // id of its result doc so the page can link to that race.
  out.latest = latestDoc ? { id: latestDoc._id, round: latestDoc.round ?? null, track: latestDoc.track ?? null } : null;
  return out;
}

// Attach `change` to each standings row: how far the driver rose (+) or fell
// (−) versus a prior ranking. A driver absent from the prior ranking gets null.
export function attachStandingsChanges(standings, prior) {
  const prevPos = new Map(prior.map((row, i) => [row.custId, i + 1]));
  standings.forEach((row, i) => {
    const before = prevPos.get(row.custId);
    row.change = before == null ? null : before - (i + 1);
  });
  return standings;
}

export function foldStandings(docs, { eventType, multipliers = {}, dropCount = 0, qualifyingPlaces = 0 } = {}) {
  const rule = standingsRuleFor({ eventType, dropCount });
  const byDriver = new Map();
  const rounds = new Set();
  for (const d of docs) {
    const round = d.round ?? d._id;
    rounds.add(round);
    const mult = multipliers[round] ?? 1;
    const cpl = countedCorners(d.track);
    // Per-round grid/finish, to derive positions gained (heat start → feature
    // finish) once both sessions of the round are seen, and the round's raw
    // points per driver for its overall order.
    const roundInfo = new Map();
    const roundPts = new Map();
    for (const s of d.simsessions ?? []) {
      for (const r of s.results ?? []) {
        let row = byDriver.get(r.custId);
        if (!row) {
          row = {
            custId: r.custId, displayName: r.displayName, rounds: {},
            total: 0, qualifying: 0, sprint: 0, feature: 0,
            poles: 0, sprintWins: 0, featureWins: 0, lapsLed: 0, starts: 0,
            fastFours: 0, positionsGained: 0,
            // Round results on the round's overall order (points across the
            // round's sessions, the results page's Overall tab).
            wins: 0, top5: 0, top10: 0,
            incidents: 0, ratedIncidents: 0, corners: 0,
          };
          byDriver.set(r.custId, row);
        }
        row.displayName = r.displayName;
        const pts = r.points?.total ?? 0;
        if (s.kind !== 'practice') roundPts.set(r.custId, (roundPts.get(r.custId) ?? 0) + pts);
        // The round total (and thus the championship total) carries the round's
        // multiplier; the tiebreak buckets below stay in raw points.
        row.rounds[round] = (row.rounds[round] ?? 0) + pts * mult;
        const info = roundInfo.get(r.custId) ?? {};
        if (s.kind === 'qualifying') {
          row.qualifying += pts;
          if (r.finish === 1) row.poles += 1;
          // A "Fast Four" is a qualifying result inside the paying places.
          if (qualifyingPlaces > 0 && r.finish >= 1 && r.finish <= qualifyingPlaces) row.fastFours += 1;
        }
        if (s.kind === 'sprint') { row.sprint += pts; if (r.finish === 1) row.sprintWins += 1; row.lapsLed += r.lapsLead ?? 0; info.sprintStart = r.start; }
        if (s.kind === 'feature') { row.feature += pts; if (r.finish === 1) row.featureWins += 1; row.lapsLed += r.lapsLead ?? 0; info.featureStart = r.start; info.featureFinish = r.finish; }
        // Every incident counts; the rate takes only those from rounds with
        // a corner count, over the corners taken there (as the stake rule does).
        if (s.kind === 'sprint' || s.kind === 'feature') {
          row.incidents += r.incidents ?? 0;
          if (cpl != null) { row.ratedIncidents += r.incidents ?? 0; row.corners += (r.lapsComplete ?? 0) * cpl; }
        }
        roundInfo.set(r.custId, info);
      }
    }
    // Net positions gained this round: heat grid (or the feature grid, with no
    // heat) to the feature finish.
    for (const [custId, info] of roundInfo) {
      const start = info.sprintStart ?? info.featureStart ?? null;
      if (start != null && info.featureFinish != null) byDriver.get(custId).positionsGained += start - info.featureFinish;
    }
    // The round's overall order — same rule as the results page's Overall tab
    // (roundTable in src/lib/format.js): round points, then feature finish.
    const order = [...roundPts.entries()].sort(([a, ap], [b, bp]) =>
      bp - ap || (roundInfo.get(a)?.featureFinish ?? Infinity) - (roundInfo.get(b)?.featureFinish ?? Infinity));
    order.forEach(([custId], i) => {
      const row = byDriver.get(custId);
      row.starts += 1;
      if (i === 0) row.wins += 1;
      if (i < 5) row.top5 += 1;
      if (i < 10) row.top10 += 1;
    });
  }
  // The counted total is the rule over each driver's per-round points. A round
  // that RAN but the driver missed counts as a droppable zero, so drops land on
  // absences before participated rounds. A drop series also records which rounds
  // were discarded, so the page can show it.
  const runRounds = [...rounds];
  for (const row of byDriver.values()) {
    const entries = runRounds.map((round) => [round, row.rounds[round] ?? 0]);
    const { total, dropped } = rule.apply(entries);
    row.total = total;
    row.dropped = dropped;
    row.ipc = row.corners > 0 ? row.ratedIncidents / row.corners : null;
  }
  const standings = [...byDriver.values()].sort((a, b) =>
    b.total - a.total || b.featureWins - a.featureWins || b.sprintWins - a.sprintWins ||
    b.poles - a.poles || a.displayName.localeCompare(b.displayName));
  // Cleaner than the field's median over the championship's races: custId → level in (0, 1].
  const clean = levelsBelowMedian(new Map(standings.filter((r) => r.ipc != null).map((r) => [r.custId, r.ipc])));
  return { rounds: [...rounds].sort((a, b) => a - b), standings, clean };
}

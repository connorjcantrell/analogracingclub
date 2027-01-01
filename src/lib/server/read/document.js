// One event in the shape the site's pages read.
//
// The pages and their folds (results, standings, stake) were written against
// one object per event, and the rewrite keeps them. This is the only place
// that knows that shape. It still carries the names the old code used, which
// the concept graph lists as hidden labels: `seriesSlug` is the event's
// championship, `simsessions` its sessions, and a heat's kind reads `sprint`.
import { tail } from '../graph/terms.js';
import { EVENT_KINDS } from '../club/index.js';

const VIEW_KIND = { heat: 'sprint', warmup: 'practice' };
const EVENT_TYPE = { 'championship-round': 'championship-fast-four', 'single-session': 'hosted-qual-race', 'special-event': 'special-qual-race' };
// iRacing reports "N/A" as the layout of a track that has only one.
const layoutName = (n) => (n && !/^n\/?a$/i.test(n.trim()) ? n : null);

export function toDocument(ev, { formats = [], photos = null } = {}) {
  const { facts } = ev;
  const isRound = facts.kind === EVENT_KINDS.round;
  const format = formats.find((f) => f.iri === ev.pointsFormat) ?? null;
  const cars = [];
  for (const s of ev.sessions) for (const r of s.rows) if (r.entry.car && !cars.includes(r.entry.car)) cars.push(r.entry.car);
  return {
    _id: String(ev.id),
    subsessionId: ev.id,
    seriesSlug: isRound ? facts.championship : null,
    round: isRound ? facts.round : null,
    eventType: EVENT_TYPE[facts.kind],
    title: isRound ? null : facts.name || ev.layout?.track || null,
    format: isRound ? null : format?.id ?? null,
    formatLabel: format?.label ?? null,
    stakeExcluded: facts.stakeExcluded,
    // The season this event's points pay into: none when it is left out of stake.
    stakeSeason: facts.stakeExcluded ? null : tail(ev.season) || null,
    track: {
      id: ev.layout?.id ?? null, name: ev.layout?.track ?? null, config: layoutName(ev.layout?.name),
      category: ev.layout?.category ?? null, corners: ev.layout?.cornersPerLap ?? null,
    },
    cars,
    startTime: ev.startTime,
    // The event's event photos, as the pages read them (see ../photos).
    images: photos?.images ?? [],
    featuredImage: photos?.featuredImage ?? null,
    simsessions: ev.sessions.map((s) => ({
      number: s.number, type: s.type, name: s.name, kind: VIEW_KIND[s.kind] ?? s.kind,
      // A qualifying session says whether the race after it started inverted;
      // without the invert it paid nothing, and the pages show no Fast Four.
      ...(s.inverted != null ? { inverted: s.inverted } : {}),
      results: s.rows.map((r) => ({
        custId: r.entry.custId,
        displayName: r.entry.name ?? `Driver ${r.entry.custId}`,
        finish: r.finish, start: r.start,
        incidents: r.entry.incidents ?? 0,
        lapsComplete: r.entry.laps,
        lapsLead: r.entry.lapsLed ?? 0,
        bestLapTime: r.entry.bestLap > 0 ? r.entry.bestLap : null,
        averageLapTime: r.entry.averageLap > 0 ? r.entry.averageLap : null,
        interval: r.gap,
        reasonOut: r.entry.reasonOut,
        points: { base: r.points - r.lapLedBonus, bonus: r.lapLedBonus, total: r.points },
      })),
    })),
  };
}

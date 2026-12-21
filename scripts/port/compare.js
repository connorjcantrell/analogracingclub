// Compare the new stack with the old site's answers that export.sh saved.
//
//   node scripts/port/compare.js <export dir> [kg url, default http://localhost:8005]
//
// For every championship: the standings row by row (totals, round points,
// dropped rounds and the counted columns) and every result (each driver's
// finish and points in each session). For the single sessions: that each is
// there, with its name and its feature points. Prints each difference and
// exits 1 when there are any; the known ones are listed in the README.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const [dir, kgUrl = 'http://localhost:8005'] = process.argv.slice(2);
if (!dir) { console.error('usage: node scripts/port/compare.js <export dir> [kg url]'); process.exit(1); }

const live = async (name) => JSON.parse(await readFile(join(dir, 'live', `${name}.json`), 'utf8'));
const kg = async (path) => { const r = await fetch(`${kgUrl}${path}`); if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`); return r.json(); };

let diffs = 0;
const diff = (msg) => { diffs += 1; console.log(`  ${msg}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const STANDING = ['total', 'rounds', 'dropped', 'qualifying', 'sprint', 'feature', 'poles', 'sprintWins', 'featureWins', 'lapsLed', 'starts', 'fastFours', 'positionsGained', 'wins', 'top5', 'top10', 'incidents', 'corners'];

for (const s of await live('series')) {
  console.log(`== ${s.slug}`);
  const [a, b] = [await live(`standings-${s.slug}`), await kg(`/api/standings?series=${s.slug}`)];
  if (!same(a.rounds, b.rounds)) diff(`rounds: old ${JSON.stringify(a.rounds)}, new ${JSON.stringify(b.rounds)}`);
  if (a.series.dropCount !== b.series.dropCount) diff(`drop count: old ${a.series.dropCount}, new ${b.series.dropCount}`);
  if (a.series.status !== b.series.status) diff(`status: old ${a.series.status}, new ${b.series.status}`);
  const rowsB = new Map(b.standings.map((r) => [r.custId, r]));
  for (const ra of a.standings) {
    const rb = rowsB.get(ra.custId);
    if (!rb) { diff(`${ra.displayName} (${ra.custId}): missing from the new standings`); continue; }
    for (const k of STANDING) if (!same(ra[k], rb[k])) diff(`${ra.displayName}: ${k} old ${JSON.stringify(ra[k])}, new ${JSON.stringify(rb[k])}`);
  }
  for (const rb of b.standings) if (!a.standings.some((r) => r.custId === rb.custId)) diff(`${rb.displayName} (${rb.custId}): only in the new standings`);
  const order = (x) => x.standings.map((r) => r.custId);
  if (!same(order(a), order(b))) diff(`standings order differs`);

  const [ra, rb] = [await live(`results-${s.slug}`), await kg(`/api/results?series=${s.slug}`)];
  const subsB = new Map(rb.rounds.flatMap((r) => r.subsessions.map((x) => [x.subsessionId, { round: r.round, multiplier: r.multiplier, ...x }])));
  for (const r of ra.rounds) for (const x of r.subsessions) {
    const y = subsB.get(x.subsessionId);
    if (!y) { diff(`round ${r.round} event ${x.subsessionId}: missing`); continue; }
    if (y.round !== r.round) diff(`event ${x.subsessionId}: round old ${r.round}, new ${y.round}`);
    if (y.multiplier !== r.multiplier) diff(`event ${x.subsessionId}: multiplier old ${r.multiplier}, new ${y.multiplier}`);
    if ((x.images ?? []).length !== (y.images ?? []).length) diff(`event ${x.subsessionId}: ${x.images?.length ?? 0} photos old, ${y.images?.length ?? 0} new`);
    if ((x.featuredImage ?? null) !== (y.featuredImage ?? null)) diff(`event ${x.subsessionId}: featured photo old ${x.featuredImage}, new ${y.featuredImage}`);
    for (const sa of x.simsessions) {
      if (sa.kind === 'practice') continue;
      const sb = y.simsessions.find((z) => z.kind === sa.kind && z.number === sa.number) ?? y.simsessions.find((z) => z.kind === sa.kind);
      if (!sb) { diff(`event ${x.subsessionId}: no ${sa.kind} session`); continue; }
      const byId = new Map(sb.results.map((q) => [q.custId, q]));
      for (const q of sa.results) {
        const w = byId.get(q.custId);
        if (!w) { diff(`event ${x.subsessionId} ${sa.kind}: ${q.displayName} missing`); continue; }
        if (q.finish !== w.finish) diff(`event ${x.subsessionId} ${sa.kind}: ${q.displayName} finish old ${q.finish}, new ${w.finish}`);
        if (q.points?.total !== w.points?.total) diff(`event ${x.subsessionId} ${sa.kind}: ${q.displayName} points old ${q.points?.total}, new ${w.points?.total}`);
      }
      if (sa.results.length !== sb.results.length) diff(`event ${x.subsessionId} ${sa.kind}: ${sa.results.length} classified old, ${sb.results.length} new`);
    }
  }
}

console.log('== single sessions');
// The old site answers with a list; the new one with a results view, its events under rounds.
const flat = (v) => (Array.isArray(v) ? v : (v.rounds ?? []).flatMap((r) => r.subsessions));
const [sa, sb] = [flat(await live('special-events')), flat(await kg('/api/special-events'))];
const feature = (d) => Object.fromEntries((d.simsessions.find((z) => z.kind === 'feature')?.results ?? []).map((q) => [q.custId, [q.finish, q.points?.total]]));
for (const x of sa) {
  const y = sb.find((z) => z.subsessionId === x.subsessionId);
  if (!y) { diff(`${x.title} (${x.subsessionId}): missing`); continue; }
  if (x.title !== y.title) diff(`${x.subsessionId}: title old "${x.title}", new "${y.title}"`);
  if ((x.stakeSeason ?? null) !== (y.stakeSeason ?? null)) diff(`${x.title}: stake season old ${x.stakeSeason}, new ${y.stakeSeason}`);
  if ((x.images ?? []).length !== (y.images ?? []).length) diff(`${x.title}: ${x.images?.length ?? 0} photos old, ${y.images?.length ?? 0} new`);
  const [fa, fb] = [feature(x), feature(y)];
  for (const [id, v] of Object.entries(fa)) if (!same(v, fb[id])) diff(`${x.title}: driver ${id} feature [finish, points] old ${JSON.stringify(v)}, new ${JSON.stringify(fb[id] ?? null)}`);
}
for (const y of sb) if (!sa.some((x) => x.subsessionId === y.subsessionId)) diff(`${y.title} (${y.subsessionId}): only on the new stack`);

console.log(diffs ? `${diffs} difference${diffs === 1 ? '' : 's'}` : 'no differences');
process.exit(diffs ? 1 : 0);

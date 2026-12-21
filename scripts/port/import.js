// The port: the old site's state, as export.sh wrote it, into the graph.
//
//   node scripts/port/import.js <export dir> [--redo] [--memory]
//
// Runs where the app's modules and environment are: inside the app container
// (port.sh does this) or in a checkout with FLUREE_URL and the store set.
// --memory runs the same steps against a graph and a store held in memory,
// to check the plan without a stack. --redo uploads events the graph already
// has; without it they are left as they are and only their photos are set.
//
// What the old site called a series is a championship here; its hosted
// sessions are single sessions. Points formats are matched by what they pay
// (see formatFor), so Summer 2026's "custom" table is found to be Fast Four
// v0 and a hosted session's "field-size" to be Incremental v1. A championship
// belongs to the season its first event starts in, as its events do.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const lib = (path) => import(pathToFileURL(join(process.cwd(), 'src', 'lib', 'server', path)).href);

// Main's format ids that name one of ours outright. Anything else, "custom"
// included, is matched by its points table.
const NAMED = { 'fast-four': 'fast-four/v1', 'fast-four-v2': 'fast-four/v2', 'field-size': 'incremental/v1', 'unscored': 'unscored/v1' };
const KINDS = { 'league-fast-four': 'championship-round', 'hosted-qual-race': 'single-session', 'special-qual-race': 'special-event' };
const VIEW_KIND = { sprint: 'heat' }; // the old site's name for a heat

/** The table a format pays for one kind of session, as { finish: points } with no zero rows. Pure. */
const tableOf = (base = {}) => Object.fromEntries(Object.entries(base).map(([k, v]) => [Number(k), Number(v)]).filter(([, v]) => v > 0));
const sameTable = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/**
 * Our format for one of the old site's. `formats` are ours as listPointsFormats
 * gives them. A named format is taken by name; otherwise the one whose tables,
 * field-size scales and lap-led bonus are the old config's. Pure. Throws when
 * none pays the same.
 */
export function formatFor({ format, pointsConfig }, formats) {
  if (NAMED[format]) {
    const f = formats.find((x) => x.id === NAMED[format]);
    if (!f) throw new Error(`the graph has no points format ${NAMED[format]} (for the old site's "${format}")`);
    return f;
  }
  const cfg = pointsConfig ?? {};
  const want = { tables: {}, fieldSize: [], lapLedBonus: 0 };
  for (const [kind, rule] of Object.entries(cfg)) {
    const ours = VIEW_KIND[kind] ?? kind;
    if (rule?.scale === 'field') want.fieldSize.push(ours);
    else { const t = tableOf(rule?.base); if (Object.keys(t).length) want.tables[ours] = t; }
    if (rule?.lapLedBonus) want.lapLedBonus = Math.max(want.lapLedBonus, Number(rule.lapLedBonus));
  }
  const match = formats.find((f) => {
    const kinds = new Set([...Object.keys(f.tables), ...Object.keys(want.tables)]);
    return [...kinds].every((k) => sameTable(f.tables[k] ?? {}, want.tables[k] ?? {}))
      && JSON.stringify([...f.fieldSize].sort()) === JSON.stringify([...want.fieldSize].sort())
      && (f.lapLedBonus ?? 0) === want.lapLedBonus;
  });
  if (!match) throw new Error(`no points format pays what the old site's "${format}" did: ${JSON.stringify(want)}`);
  return match;
}

/** The season (by slug) whose window holds instant `at`, among the old site's seasons. Pure. */
export function seasonHolding(seasons, at, slugify) {
  const t = new Date(at).getTime();
  const sorted = [...seasons].sort((a, b) => new Date(a.startsAt) - new Date(b.startsAt));
  for (let i = 0; i < sorted.length; i += 1) {
    const s = sorted[i];
    const start = new Date(s.startsAt).getTime();
    const end = s.endsAt ? new Date(s.endsAt).getTime() : sorted[i + 1] ? new Date(sorted[i + 1].startsAt).getTime() : Infinity;
    if (t >= start && t < end) return slugify(s.name);
  }
  return null;
}

/**
 * What to do, worked out from the manifest. Pure apart from reading our
 * formats and slugify from the app.
 *   { seasons: [{ name, startsAt, endsAt }],
 *     championships: [{ slug, name, season, pointsFormat, droppedRounds, schedule }],
 *     events: [{ id, file, what }], photos: [{ id, images, featuredImage }] }
 */
export async function plan(manifest, { formats, slugify }) {
  const seasons = manifest.seasons.map((s) => ({ name: s.name, startsAt: new Date(s.startsAt), endsAt: s.endsAt ? new Date(s.endsAt) : null }));
  const subs = [...manifest.subsessions].sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));
  const championships = manifest.series.map((s) => {
    const first = subs.find((d) => d.seriesSlug === s.slug);
    return {
      slug: s.slug, name: s.name,
      season: first ? seasonHolding(manifest.seasons, first.startTime, slugify) : null,
      pointsFormat: formatFor(s, formats).id,
      droppedRounds: s.dropCount ?? 0,
      schedule: (s.schedule ?? []).map((r) => ({ track: r.track ?? null, date: r.date ?? null, doublePoints: (r.multiplier ?? 1) === 2 })),
    };
  });
  const events = subs.map((d) => {
    const kind = KINDS[d.eventType];
    if (!kind) throw new Error(`event ${d.subsessionId}: unknown event type ${d.eventType}`);
    const stakeExcluded = d.stakeExcluded === true;
    const what = kind === 'championship-round'
      ? { kind, championship: d.seriesSlug, round: d.round, stakeExcluded }
      : { kind, name: d.title ?? null, pointsFormat: formatFor(d, formats).id, stakeExcluded };
    return { id: d.subsessionId, file: `events/${d.subsessionId}.json`, what };
  });
  const photos = subs.filter((d) => d.images?.length).map((d) => ({ id: d.subsessionId, images: d.images.map(({ url, name, bytes }) => ({ url, name, bytes })), featuredImage: d.featuredImage ?? null }));
  return { seasons, championships, events, photos };
}

/** Carry the plan out against the current graph and store. Returns a summary. */
export async function run(dir, { redo = false, log = console.log } = {}) {
  const [{ loadPointsFormats, listPointsFormats }, { createSeason, listSeasons }, { createChampionship, updateChampionship }, { loadClub, slugify }, { uploadEvent }, { setPhotos }, { championshipStatus }] = await Promise.all([
    lib('points/index.js'), lib('season.js'), lib('club/championships.js'), lib('club/index.js'), lib('upload/index.js'), lib('photos/index.js'), lib('club/index.js'),
  ]);
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  await loadPointsFormats();
  const p = await plan(manifest, { formats: await listPointsFormats(), slugify });
  const out = { seasons: 0, championships: 0, uploaded: 0, kept: 0, photos: 0, notes: [] };

  const have = new Set((await listSeasons()).map((s) => s.slug));
  for (const s of p.seasons) {
    if (have.has(slugify(s.name))) { log(`season ${s.name}: already there`); continue; }
    await createSeason(s);
    out.seasons += 1;
    log(`season ${s.name}: created, from ${s.startsAt.toISOString().slice(0, 10)}`);
  }

  let club = await loadClub();
  for (const c of p.championships) {
    const { schedule, ...fields } = c;
    if (club.championships.some((x) => x.slug === c.slug)) await updateChampionship(c.slug, { ...fields, schedule });
    else { await createChampionship({ ...fields, rounds: Math.max(1, schedule.length) }); await updateChampionship(c.slug, { schedule }); }
    out.championships += 1;
    log(`championship ${c.slug}: ${c.pointsFormat}, ${schedule.length} rounds, ${c.droppedRounds} dropped, season ${c.season ?? 'none'}`);
  }

  club = await loadClub();
  for (const e of p.events) {
    if (!redo && club.events.has(e.id)) { out.kept += 1; log(`event ${e.id}: already in the graph, kept`); continue; }
    const r = await uploadEvent(await readFile(join(dir, e.file)), e.what);
    out.uploaded += 1;
    for (const n of r.notes) out.notes.push(`${e.id}: ${n}`);
    const what = e.what.kind === 'championship-round' ? `${e.what.championship} round ${e.what.round}` : `${e.what.kind} "${e.what.name ?? ''}" (${e.what.pointsFormat})`;
    log(`event ${e.id}: ${r.track}, ${what}, ${r.drivers} drivers, season ${r.season ?? 'none'}${r.notes.length ? ` [${r.notes.length} note${r.notes.length === 1 ? '' : 's'}]` : ''}`);
  }

  for (const ph of p.photos) {
    const n = await setPhotos(ph.id, ph);
    out.photos += n;
    log(`photos ${ph.id}: ${n}${ph.featuredImage ? ', one featured' : ''}`);
  }

  club = await loadClub();
  for (const c of club.championships) {
    const st = championshipStatus(c, club.events);
    log(`${c.slug}: ${st.uploaded} of ${st.specified} rounds uploaded${st.complete ? ', complete' : ''}`);
  }
  for (const n of out.notes) log(`note ${n}`);
  return out;
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) { console.error('usage: node scripts/port/import.js <export dir> [--redo] [--memory]'); process.exit(1); }
  if (args.includes('--memory')) {
    const [{ useGraph, memoryGraph }, { useStore, memoryStore }] = await Promise.all([lib('graph/index.js'), lib('store/index.js')]);
    useGraph(memoryGraph()); useStore(memoryStore());
  }
  try {
    const out = await run(dir, { redo: args.includes('--redo') });
    console.log(`done: ${out.seasons} seasons and ${out.championships} championships written, ${out.uploaded} events uploaded, ${out.kept} kept, ${out.photos} photos set`);
  } catch (e) {
    console.error(`port failed: ${e.message}`);
    process.exit(1);
  }
}

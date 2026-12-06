import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overallTable, standingsTable, stakeTable, raceLine, raceNotes, standingsNotes, listNames, postDescription, postResultToDiscord, sendDue, STAGGER_MS, RETRY_MS, MAX_ATTEMPTS, TOP } from '../src/lib/server/discord/index.js';
import { tableSvg, renderPng, WIDTH, SCALE } from '../src/lib/server/discord/render.js';
import { indexEvents } from '../src/lib/server/results.js';
import { foldStandings } from '../src/lib/server/standings/index.js';
import { foldStake } from '../src/lib/server/stake/index.js';

// A twelve-driver round of a Fast Four championship: qualifying, a heat and
// a feature, on a layout with a corner count so the rates (and the green) show.
const N = 12;
const name = (i) => (i === 1 ? 'Ann <Amp> & Co' : `Driver ${String.fromCharCode(64 + i)}`);
const res = (i, finish, pts, extra = {}) => ({ custId: i, displayName: name(i), finish, start: finish, lapsComplete: 10, lapsLead: 0, incidents: i % 4, bestLapTime: 900000 + finish * 1000, points: { total: pts, bonus: 0 }, ...extra });
const doc = (round, flip = 0) => ({
  _id: `r${round}`, seriesSlug: 'gt', round, startTime: `2026-10-0${round}T20:00:00Z`, stakeSeason: 'fall',
  track: { name: 'Laguna Seca', config: 'Full Course', corners: 11 }, eventType: 'league-fast-four',
  simsessions: [
    { kind: 'qualifying', results: Array.from({ length: N }, (_, k) => res(((k + flip) % N) + 1, k + 1, k < 4 ? 4 - k : 0)) },
    { kind: 'sprint', results: Array.from({ length: N }, (_, k) => res(((k + flip) % N) + 1, k + 1, N - k)) },
    { kind: 'feature', results: Array.from({ length: N }, (_, k) => res(((k + flip) % N) + 1, k + 1, 2 * (N - k), { lapsLead: k === 0 ? 10 : 0 })) },
  ],
});
const series = { slug: 'gt', name: 'Fall GT', eventType: 'league-fast-four', schedule: [{ round: 1, multiplier: 1 }, { round: 2, multiplier: 2 }], pointsConfig: { qualifying: { base: { 1: 4, 2: 3, 3: 2, 4: 1 } } } };
const docs = [doc(1), doc(2, 3)];
const ev = indexEvents({ docs: [docs[1]], series: [series], seasons: [] }).events[0];

test('the overall table is the results list’s top eight as a phone shows it: the feature finish, the rate and the points with the round’s multiplier', () => {
  const t = overallTable(ev);
  assert.equal(t.rows.length, TOP);
  assert.deepEqual(t.columns.map((c) => c.head), ['Pos', 'Driver', 'Feature', 'Inc/corner', 'Points 2×']);
  const first = t.rows[0].cells;
  assert.equal(first[0].text, '1');
  // Driver 4 won the feature of round 2 (flip 3).
  assert.deepEqual(first.slice(1, 3), [{ text: 'Driver D', style: 'drv' }, { text: 'P1', style: 'num' }]);
  assert.deepEqual(first.at(-1), { text: String((4 + 12 + 24) * 2), style: 'total' });
  // A single-race event: the order is the finish, so that column goes.
  const single = indexEvents({ docs: [{ ...docs[1], _id: 'x', seriesSlug: null, round: null, eventType: 'hosted-qual-race', simsessions: docs[1].simsessions.filter((s) => s.kind !== 'sprint') }], series: [], seasons: [] }).events[0];
  assert.deepEqual(overallTable(single).columns.map((c) => c.head), ['Pos', 'Driver', 'Inc/corner', 'Points']);
  // Driver 4 has no incidents (4 % 4), so sits under the median and is green.
  assert.ok(t.rows[0].clean > 0);
  assert.equal(t.title, 'Round 2 · 2× · Laguna Seca — Full Course');
});

test('the standings table is the championship’s top eight after the round as a phone shows it, with the movement', () => {
  const standings = foldStandings(docs, { multipliers: { 1: 1, 2: 2 }, qualifyingPlaces: 4 });
  standings.standings.forEach((r) => { r.change = r.custId === 4 ? 2 : 0; });
  standings.latest = { id: 'r2', round: 2, track: docs[1].track };
  const t = standingsTable(standings, series, { afterRound: 2, title: 'Fall 2026 Championship' });
  assert.equal(t.rows.length, TOP);
  assert.equal(t.title, 'Fall 2026 Championship');
  assert.equal(standingsTable(standings, series).title, 'Fall GT');
  assert.deepEqual(t.columns.map((c) => c.head), ['Pos', 'Driver', 'Inc/corner', 'Total']);
  assert.equal(t.meta, 'After Round 2 · Laguna Seca — Full Course');
  const d4 = t.rows.find((r) => r.cells[1].text === 'Driver D');
  assert.deepEqual(d4.cells[0].chg, { text: '▲2', up: true });
  assert.equal(d4.cells[1].style, 'drvd');
  assert.equal(d4.cells.at(-1).style, 'total');
});

test('the stake table is the season’s top eight, a provisional stake in the muted italic', () => {
  const stake = { season: { name: 'Fall 2026' }, ...foldStake(docs) };
  const t = stakeTable(stake);
  assert.equal(t.rows.length, TOP);
  assert.equal(t.title, 'Fall 2026 Season');
  assert.deepEqual(t.columns.map((c) => c.head), ['Pos', 'Driver', 'IPC', 'Stake']);
  assert.equal(t.meta, `After 2 sessions · ${stake.pool} points paid`);
  // Two races in: everyone is through the gate, so every stake is firm.
  assert.ok(t.rows.every((r) => r.cells.at(-1).style === 'total'));
  const early = stakeTable({ season: { name: 'Fall 2026' }, ...foldStake(docs.slice(0, 1)) });
  assert.ok(early.rows.every((r) => r.cells.at(-1).style === 'prov'));
  assert.match(early.rows[0].cells.at(-1).text, /^\d+\.\d%$/);
});

test('the SVG escapes names, paints a clean row green and lays the columns across the width', () => {
  const svg = tableSvg(overallTable(ev));
  assert.ok(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}"`));
  // Ann won round 1, so she is in that table; round 2's top eight leaves her out.
  const r1 = tableSvg(overallTable(indexEvents({ docs: [docs[0]], series: [series], seasons: [] }).events[0]));
  assert.ok(r1.includes('>Ann &lt;Amp&gt;'));
  assert.ok(!r1.includes('<Amp>'));
  assert.ok(svg.includes('<linearGradient id="g0"'));
  assert.ok(svg.includes('>POINTS 2×<'));
  // A long name wraps to a second line, as the phone's table wraps it.
  const long = tableSvg({ columns: [{ head: 'Pos', width: 44 }, { head: 'Driver' }, { head: 'Total', width: 64, align: 'right' }], rows: [{ cells: [{ text: '1', style: 'pos' }, { text: 'Maximilian Featherstonehaugh-Worthington the Third', style: 'drvd' }, { text: '10', style: 'total' }] }] });
  assert.ok(long.includes('>Maximilian<') || long.includes('>Maximilian Featherstonehaugh-Worthington<'));
  // No rows: a note, not an empty frame.
  assert.ok(tableSvg({ label: 'x', title: 'y', meta: '', columns: [{ head: 'Pos', width: 80 }, { head: 'Driver' }], rows: [] }).includes('Nothing to show yet.'));
});

test('the SVG rasterizes to a PNG at a phone’s scale', async () => {
  const png = await renderPng(tableSvg(stakeTable({ season: { name: 'Fall 2026' }, ...foldStake(docs) })));
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  // Width from the IHDR chunk.
  assert.equal(png.readUInt32BE(16), WIDTH * SCALE);
});

test('a post’s line names a championship round by its number of the schedule’s rounds at the track, and any other race by the track alone', () => {
  assert.equal(raceLine(ev, series), 'round 2 of 2 at Laguna Seca — Full Course');
  assert.equal(raceLine(ev, { ...series, schedule: [] }), 'round 2 at Laguna Seca — Full Course');
  assert.equal(raceLine(ev, series, { withRound: false }), 'the race at Laguna Seca — Full Course');
  const single = indexEvents({ docs: [{ ...docs[1], _id: 'x', seriesSlug: null, round: null, eventType: 'hosted-qual-race', title: 'Friday Cup' }], series: [], seasons: [] }).events[0];
  assert.equal(raceLine(single), 'the race at Laguna Seca — Full Course');
});

test('the race post notes the hard charger (every driver tied on the gain) and the cleanest driver, when there is one', () => {
  // Round 2 as filed: everyone finishes the feature where they started the heat, so nobody charged;
  // drivers 4, 8 and 12 (i % 4) have no incidents, the rest do.
  assert.deepEqual(raceNotes(ev), ['Cleanest: Driver D, Driver H and Driver L, without an incident.']);

  // Driver 12 from 11th on the heat grid to the feature win, Driver 11 from 12th to second: both up 10.
  const charged = structuredClone(docs[0]);
  const heat = charged.simsessions[1].results;
  heat.find((r) => r.custId === 12).start = 11;
  heat.find((r) => r.custId === 11).start = 12;
  const feat = charged.simsessions[2].results;
  const order = [12, 11, ...Array.from({ length: N - 2 }, (_, k) => k + 1)];
  charged.simsessions[2].results = order.map((custId, k) => ({ ...feat.find((r) => r.custId === custId), finish: k + 1, start: k + 1 }));
  // Everybody but Ann (a lone incident over the two races) picks up incidents, so she alone is cleanest; drivers 4, 8, 12 take some.
  for (const s of charged.simsessions) for (const r of s.results) r.incidents = r.custId === 1 ? (s.kind === 'feature' ? 1 : 0) : 2;
  const cev = indexEvents({ docs: [charged], series: [series], seasons: [] }).events[0];
  assert.deepEqual(raceNotes(cev), [
    'Hard chargers: Driver L and Driver K, each up 10 positions from the heat grid to the feature finish.',
    'Cleanest: Ann <Amp> & Co, at 0.005 incidents per corner.',
  ]);
  // A lone charger (Driver K now started the heat 11th, up 9), and with no corner count the rate reads as incidents over laps.
  heat.find((r) => r.custId === 11).start = 11;
  charged.track = { name: 'Laguna Seca', config: 'Full Course' };
  const lone = indexEvents({ docs: [charged], series: [series], seasons: [] }).events[0];
  assert.deepEqual(raceNotes(lone), [
    'Hard charger: Driver L, up 10 positions from the heat grid to the feature finish.',
    'Cleanest: Ann <Amp> & Co, with 1 incident over 20 laps.',
  ]);
  // A single race: the gain runs from its own grid. Driver 12 won from 11th.
  const oneRace = { ...charged, _id: 'x', seriesSlug: null, round: null, eventType: 'hosted-qual-race', simsessions: charged.simsessions.filter((s) => s.kind !== 'sprint') };
  oneRace.simsessions[1].results[0].start = 11;
  assert.equal(raceNotes(indexEvents({ docs: [oneRace], series: [], seasons: [] }).events[0])[0], 'Hard charger: Driver L, up 10 positions from the grid to the finish.');
  // Everyone tied on the rate: nobody is the cleanest.
  for (const s of charged.simsessions) for (const r of s.results) r.incidents = 0;
  assert.deepEqual(raceNotes(indexEvents({ docs: [charged], series: [series], seasons: [] }).events[0]).filter((n) => n.startsWith('Cleanest')), []);
  // Many tied: three named and the rest counted.
  assert.equal(listNames(['A', 'B', 'C', 'D', 'E']), 'A, B, C and 2 others');
  assert.equal(listNames(['A', 'B', 'C', 'D']), 'A, B, C and D');
  assert.equal(listNames(['A']), 'A');
});

test('the standings post notes a change of order inside the top three, and nothing on the first round', () => {
  const rows = (xs) => ({ standings: xs.map(([displayName, change]) => ({ displayName, change })) });
  assert.deepEqual(standingsNotes(rows([['A', null], ['B', null], ['C', null]])), []);
  assert.deepEqual(standingsNotes(rows([['A', 0], ['B', 0], ['C', 0], ['D', 1], ['E', -1]])), []);
  assert.deepEqual(standingsNotes(rows([['A', 0], ['B', 2], ['C', -1], ['D', -1], ['E', 0]])),
    ['B climbs to 2nd from 4th, C drops to 3rd and D drops out of the top three to 4th.']);
  assert.deepEqual(standingsNotes(rows([['A', 1], ['B', -1], ['C', 0]])),
    ['A takes the lead of the championship from 2nd and B drops to 2nd.']);
  assert.deepEqual(standingsNotes(rows([['A', 0], ['B', 0], ['C', null], ['D', -1]])),
    ['C is new to the top three in 3rd and D drops out of the top three to 4th.']);
});

test('an embed’s description is the linked line ("for" a race’s results, "after" it for the standings and stake) with each note under it', () => {
  const post = { key: 'overall', link: 'Results', url: 'https://x/results/r2', race: 'round 2 of 2 at Laguna Seca', notes: ['Hard charger: Driver L, up 10 positions from the heat grid to the feature finish.'] };
  assert.equal(postDescription(post), '[Results](https://x/results/r2) for round 2 of 2 at Laguna Seca\nHard charger: Driver L, up 10 positions from the heat grid to the feature finish.');
  assert.equal(postDescription({ ...post, notes: [] }), '[Results](https://x/results/r2) for round 2 of 2 at Laguna Seca');
  assert.equal(postDescription({ key: 'standings', link: 'Standings', url: 'https://x/standings', race: 'round 2 of 2 at Laguna Seca' }), '[Standings](https://x/standings) after round 2 of 2 at Laguna Seca');
  assert.equal(postDescription({ key: 'stake', link: 'Stake', url: 'https://x/stake', race: 'the race at Laguna Seca' }), '[Stake](https://x/stake) after the race at Laguna Seca');
});

// A stand-in for the discordQueue collection: just the calls the queue makes.
function fakeDb() {
  const rows = new Map();
  const matches = (doc, f) => Object.entries(f).every(([k, v]) => (v && typeof v === 'object' && '$lte' in v ? doc[k] <= v.$lte : doc[k] === v));
  const coll = {
    find: (f) => ({ sort: () => ({ toArray: async () => [...rows.values()].filter((d) => matches(d, f)).sort((a, b) => a.sendAt - b.sendAt) }) }),
    insertMany: async (docs) => docs.forEach((d) => rows.set(d._id, { ...d })),
    deleteMany: async (f) => { for (const [id, d] of rows) if (matches(d, f)) rows.delete(id); },
    deleteOne: async (f) => { for (const [id, d] of rows) if (matches(d, f)) { rows.delete(id); break; } },
    updateOne: async (f, { $set }) => { for (const d of rows.values()) if (matches(d, f)) Object.assign(d, $set); },
  };
  return { db: { collection: () => coll }, rows };
}
const spec = { columns: [{ head: 'Pos', width: 44 }, { head: 'Driver' }], rows: [] };
const bundle = { posts: [{ key: 'overall', table: spec }, { key: 'standings', table: spec }, { key: 'stake', table: spec }], skipped: [] };

test('the first post goes out at once and the rest wait in the queue five minutes apart, a repeat replacing them', async () => {
  const { db, rows } = fakeDb();
  const sent = [];
  const send = async (url, post) => { sent.push(post.key); };
  const load = async () => bundle;
  const t0 = Date.parse('2026-12-05T20:00:00Z');
  const out = await postResultToDiscord(db, 'gt:1', { webhookUrl: 'https://hook', send, load, now: t0 });
  assert.deepEqual(out, { posted: ['overall'], scheduled: [{ key: 'standings', inMinutes: 5 }, { key: 'stake', inMinutes: 10 }], skipped: [] });
  assert.deepEqual(sent, ['overall']);
  assert.deepEqual([...rows.values()].map((r) => [r._id, r.sendAt.getTime() - t0]), [['gt:1:standings', STAGGER_MS], ['gt:1:stake', 2 * STAGGER_MS]]);
  // Nothing is due yet; at five minutes the standings go, at ten the stake.
  assert.deepEqual(await sendDue(db, { now: t0 + STAGGER_MS - 1, webhookUrl: 'https://hook', send, load }), []);
  assert.deepEqual(await sendDue(db, { now: t0 + STAGGER_MS, webhookUrl: 'https://hook', send, load }), ['gt:1:standings']);
  assert.deepEqual(sent, ['overall', 'standings']);
  assert.deepEqual(await sendDue(db, { now: t0 + 2 * STAGGER_MS, webhookUrl: 'https://hook', send, load }), ['gt:1:stake']);
  assert.equal(rows.size, 0);
  // Posting the result again clears what was still waiting and starts the clock over.
  await postResultToDiscord(db, 'gt:1', { webhookUrl: 'https://hook', send, load, now: t0 });
  await postResultToDiscord(db, 'gt:1', { webhookUrl: 'https://hook', send, load, now: t0 + 60_000 });
  assert.deepEqual([...rows.values()].map((r) => r.sendAt.getTime() - t0), [60_000 + STAGGER_MS, 60_000 + 2 * STAGGER_MS]);
  // No stagger: all in turn, awaited, nothing queued.
  const { db: db2, rows: rows2 } = fakeDb();
  sent.length = 0;
  assert.deepEqual(await postResultToDiscord(db2, 'gt:1', { webhookUrl: 'https://hook', send, load, stagger: 0 }), { posted: ['overall', 'standings', 'stake'], scheduled: [], skipped: [] });
  assert.deepEqual(sent, ['overall', 'standings', 'stake']);
  assert.equal(rows2.size, 0);
  // No webhook: nothing goes.
  await assert.rejects(postResultToDiscord(db2, 'gt:1', { webhookUrl: '', send, load }), /not set/);
});

test('a queued post that fails is tried again a minute later, then dropped; one whose result is gone is dropped at once', async () => {
  const { db, rows } = fakeDb();
  const t0 = Date.parse('2026-12-05T20:00:00Z');
  rows.set('gt:1:standings', { _id: 'gt:1:standings', resultId: 'gt:1', key: 'standings', sendAt: new Date(t0), attempts: 0 });
  rows.set('gt:9:stake', { _id: 'gt:9:stake', resultId: 'gt:9', key: 'stake', sendAt: new Date(t0), attempts: 0 });
  const load = async (db, id) => (id === 'gt:1' ? bundle : null);
  const failing = async () => { throw new Error('Discord 500'); };
  const quiet = mockConsole();
  try {
    assert.deepEqual(await sendDue(db, { now: t0, webhookUrl: 'https://hook', send: failing, load }), []);
    assert.equal(rows.has('gt:9:stake'), false);
    assert.deepEqual([rows.get('gt:1:standings').attempts, rows.get('gt:1:standings').sendAt.getTime() - t0], [1, RETRY_MS]);
    for (let i = 1; i < MAX_ATTEMPTS; i++) await sendDue(db, { now: t0 + i * RETRY_MS, webhookUrl: 'https://hook', send: failing, load });
    assert.equal(rows.size, 0);
  } finally { quiet.restore(); }
});

function mockConsole() {
  const { log, error } = console;
  console.log = () => {}; console.error = () => {};
  return { restore() { console.log = log; console.error = error; } };
}

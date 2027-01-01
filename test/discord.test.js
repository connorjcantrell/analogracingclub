import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultOrder, raceLine, resultMessage, welcomePost, resultSummary, postResultToDiscord, TOP } from '../src/lib/server/discord/index.js';
import { setLink, tag, mentionedUsers, mentionedRoles } from '../src/lib/server/discord/links.js';
import { toStored, nextEvent, eventTriples, readEvents, STATUS, STALE_MS } from '../src/lib/server/discord/events.js';
import { useGraph, memoryGraph } from '../src/lib/server/graph/index.js';
import { useStore, memoryStore } from '../src/lib/server/store/index.js';
import { forgetSnapshot } from '../src/lib/server/read/index.js';
import { indexEvents } from '../src/lib/server/results.js';
import { setUpClub, uploadRound, uploadLongBeach, ROUNDS, LONG_BEACH } from './helpers/club.js';

// A twelve-driver round of a Fast Four championship: qualifying, a heat and
// a feature, on a layout with a corner count so the rates are per corner.
const N = 12;
const name = (i) => (i === 1 ? 'Ann Amp' : `Driver ${String.fromCharCode(64 + i)}`);
const res = (i, finish, pts, extra = {}) => ({ custId: i, displayName: name(i), finish, start: finish, lapsComplete: 10, lapsLead: 0, incidents: i % 4, bestLapTime: 900000 + finish * 1000, points: { total: pts, bonus: 0 }, ...extra });
const doc = (round, flip = 0) => ({
  _id: `r${round}`, seriesSlug: 'gt', round, startTime: `2026-10-0${round}T20:00:00Z`, stakeSeason: 'fall',
  track: { name: 'Laguna Seca', config: 'Full Course', corners: 11 }, eventType: 'championship-fast-four',
  simsessions: [
    { kind: 'qualifying', results: Array.from({ length: N }, (_, k) => res(((k + flip) % N) + 1, k + 1, k < 4 ? 4 - k : 0)) },
    { kind: 'sprint', results: Array.from({ length: N }, (_, k) => res(((k + flip) % N) + 1, k + 1, N - k)) },
    { kind: 'feature', results: Array.from({ length: N }, (_, k) => res(((k + flip) % N) + 1, k + 1, 2 * (N - k), { lapsLead: k === 0 ? 10 : 0 })) },
  ],
});
const series = { slug: 'gt', name: 'Fall GT', season: 'fall', eventType: 'championship-fast-four', schedule: [{ round: 1, multiplier: 1 }, { round: 2, multiplier: 2 }], qualifyingPlaces: 4 };
const docs = [doc(1), doc(2, 3)];
const ev = indexEvents({ docs: [docs[1]], series: [series], seasons: [] }).events[0];
const single = (d) => indexEvents({ docs: [{ ...d, _id: 'x', seriesSlug: null, round: null, eventType: 'hosted-qual-race', simsessions: d.simsessions.filter((s) => s.kind !== 'sprint') }], series: [], seasons: [] }).events[0];

test('a linked driver is tagged, an unlinked one named, and a message’s mentions are its tagged users, each once', () => {
  const links = new Map([[7, '555']]);
  assert.equal(tag(links, { custId: 7, name: 'Ann' }), '<@555>');
  assert.equal(tag(links, { custId: 8, name: 'Bob' }), 'Bob');
  assert.equal(tag(null, { custId: 7, name: 'Ann' }), 'Ann');
  assert.deepEqual(mentionedUsers('1. <@555> +3\n2. Bob +1\n3. <@555> 0.000\n<@&900>'), ['555']);
  assert.deepEqual(mentionedUsers('nobody'), []);
  assert.deepEqual(mentionedRoles('Welcome <@555> to <@&900>: ok\n<@&900>'), ['900']);
});

test('the race is named by its round of the schedule’s rounds at the track, or by the track alone, never the configuration', () => {
  assert.equal(raceLine(ev, series), 'round 2 of 2 at Laguna Seca');
  assert.equal(raceLine(ev, { ...series, schedule: [] }), 'round 2 at Laguna Seca');
  assert.equal(raceLine(single(docs[1])), 'Laguna Seca');
});

test('the results run in the round’s overall order, points across the sessions then the feature finish, each with those points', () => {
  // doc(2, 3): the k-th finisher in every session is driver ((k + 3) % 12) + 1, so Driver D won everything: 4 + 12 + 24 points.
  assert.deepEqual(resultOrder(ev.sub).slice(0, 3).map((d) => d.name), ['Driver D', 'Driver E', 'Driver F']);
  assert.deepEqual(resultOrder(ev.sub)[0], { custId: 4, name: 'Driver D', points: 40 });
  assert.deepEqual(resultOrder(single(docs[1]).sub).slice(0, 2).map((d) => d.name), ['Driver D', 'Driver E']);
  assert.deepEqual(resultOrder(null), []);
});

test('the results post lists the top eight with their points under a heading that links the results page, then links the standings, tagging linked drivers; the welcome is a post of its own', () => {
  const d = (name, points = 0) => ({ custId: name, name, points });
  const summary = {
    race: 'round 2 of 2 at Laguna Seca', url: 'https://x/results/r2', standingsUrl: 'https://x/standings?series=gt', afterRound: 2, links: new Map([['B', '555'], ['P', '777']]), roleId: '900',
    results: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((n, i) => d(n, 40 - 4 * i)),
    welcome: [d('P'), d('Q')],
  };
  assert.equal(resultMessage(summary), [
    '[Results · round 2 of 2 at Laguna Seca](<https://x/results/r2>)',
    '1. A · 40 pts', '2. <@555> · 36 pts', '3. C · 32 pts', '4. D · 28 pts', '5. E · 24 pts', '6. F · 20 pts', '7. G · 16 pts', '8. H · 12 pts',
    '',
    '[Standings after round 2](<https://x/standings?series=gt>)',
  ].join('\n'));
  assert.equal(welcomePost(summary), 'Welcome <@777> and Q to <@&900>: clean, fair and good to share a track with.');
  assert.equal(welcomePost({ ...summary, welcome: [] }), null);
  assert.equal(TOP, 8);
  // Nobody linked: names throughout.
  assert.match(resultMessage({ ...summary, links: new Map() }), /\n2\. B · 36 pts\n/);
  // A single race has no standings.
  const bare = { ...summary, race: 'Laguna Seca', afterRound: null, standingsUrl: null, results: summary.results.slice(0, 2) };
  assert.equal(resultMessage(bare), ['[Results · Laguna Seca](<https://x/results/r2>)', '1. A · 40 pts', '2. <@555> · 36 pts'].join('\n'));
  // A round with no schedule has no round number for the standings.
  assert.match(resultMessage({ ...summary, afterRound: null }), /\n\[Standings\]\(<https:\/\/x\/standings\?series=gt>\)$/);
});

test('the summary of a real round, from the test set: Fall 2026’s finale and the Long Beach single session', async () => {
  useGraph(memoryGraph()); useStore(memoryStore()); forgetSnapshot();
  await setUpClub();
  for (let r = 1; r <= 6; r++) await uploadRound(r);
  await uploadLongBeach();
  const s = await resultSummary(String(ROUNDS[5]), { origin: 'https://x' });
  assert.equal(s.race, 'round 6 of 6 at Knockhill Racing Circuit');
  assert.equal(s.url, `https://x/results/${ROUNDS[5]}`);
  assert.equal(s.standingsUrl, 'https://x/standings?series=fall-2026');
  assert.deepEqual(s.links, new Map());
  assert.equal(s.afterRound, 6);
  assert.ok(s.results.length > 8 && s.results.every((d) => Number.isFinite(d.points)) && s.results[0].points >= s.results[1].points);
  const r2 = await resultSummary(String(ROUNDS[1]));
  const text = resultMessage(s);
  assert.match(text, /^\[Results · round 6 of 6 at Knockhill Racing Circuit\]\(<https:\/\/x\/results\/89569309>\)\n1\. .* · \d+ pts\n/);
  assert.match(text, /\n\n\[Standings after round 6\]\(<https:\/\/x\/standings\?series=fall-2026>\)$/);
  assert.equal(text.split('\n').filter((l) => /^\d\. /.test(l)).length, 8);
  // Round 1 brought nobody into good company (nobody had two events); round 2 did, and gets a welcome post, as the season stood then.
  assert.deepEqual((await resultSummary(String(ROUNDS[0]))).welcome, []);
  assert.ok(r2.welcome.length > 0);
  assert.match(welcomePost({ ...r2, roleId: '900' }), new RegExp(`^Welcome ${r2.welcome.length === 1 ? '' : '.* and '}${r2.welcome.at(-1).name} to <@&900>: clean, fair and good to share a track with\\.$`));
  assert.ok(!resultMessage(r2).includes('Welcome'));
  // Link one of them to Discord: the welcome tags them instead of naming them.
  await setLink(r2.welcome[0].custId, '123456789012345678');
  const tagged = welcomePost(await resultSummary(String(ROUNDS[1]), { origin: 'https://x', roleId: '900' }));
  assert.match(tagged, /^Welcome <@123456789012345678>/);
  assert.ok(!tagged.includes(r2.welcome[0].name));
  // Long Beach: a single session has no standings.
  const lb = await resultSummary(String(LONG_BEACH));
  assert.equal(lb.race, 'Long Beach Street Circuit');
  assert.deepEqual([lb.standingsUrl, lb.welcome], [null, []]);
  assert.ok(lb.results.length > 0);
  assert.ok(!resultMessage(lb).includes('Standings'));
  assert.equal(await resultSummary('1'), null);
});

test('posting sends the welcome first and then the results, each letting only its own mentions through, and says when there is no webhook or no such event', async () => {
  const sent = [];
  const send = async (url, text, opts) => { sent.push([url, text, opts]); };
  const summary = { race: 'X', url: 'https://x/results/1', results: [{ custId: 1, name: 'A', points: 2 }, { custId: 2, name: 'B', points: 1 }], welcome: [{ custId: 2, name: 'B' }], roleId: '900', links: new Map([[2, '555']]) };
  const load = async (id) => (id === '1' ? summary : null);
  const out = await postResultToDiscord('1', { webhookUrl: 'https://hook', send, load });
  assert.deepEqual(out, { posted: true, welcome: welcomePost(summary), text: resultMessage(summary) });
  assert.deepEqual(sent, [
    ['https://hook', 'Welcome <@555> to <@&900>: clean, fair and good to share a track with.', { users: ['555'], roles: ['900'] }],
    ['https://hook', resultMessage(summary), { users: ['555'], roles: [] }],
  ]);
  // Nobody welcomed: one post. Nobody tagged: nothing may mention anyone.
  sent.length = 0;
  const bare = await postResultToDiscord('1', { webhookUrl: 'https://hook', send, load: async () => ({ ...summary, welcome: [], links: new Map() }) });
  assert.equal(bare.welcome, null);
  assert.deepEqual(sent.map((x) => x[2]), [{ users: [], roles: [] }]);
  await assert.rejects(postResultToDiscord('1', { webhookUrl: '', send, load }), /not set/);
  await assert.rejects(postResultToDiscord('9', { webhookUrl: 'https://hook', send, load }), /no such event/);
  // A refused send is the caller's to report.
  await assert.rejects(postResultToDiscord('1', { webhookUrl: 'https://hook', send: async () => { throw new Error('Discord 429'); }, load }), /429/);
});

test('the server’s scheduled events: the stored shape, the triples, and which one is next', () => {
  const now = new Date('2026-12-05T20:00:00Z');
  const api = (id, start, status = STATUS.SCHEDULED, extra = {}) => ({ id, name: `Round ${id}`, scheduled_start_time: start, scheduled_end_time: null, status, entity_type: 3, entity_metadata: { location: 'iRacing' }, image: null, ...extra });
  const stored = toStored(api('1', '2026-12-06T02:00:00Z', STATUS.SCHEDULED, { image: 'abc', recurrence_rule: {} }), now);
  assert.equal(stored.image, 'https://cdn.discordapp.com/guild-events/1/abc.png?size=1024');
  assert.equal(stored.recurring, true);
  assert.equal(stored.location, 'iRacing');
  assert.deepEqual(readEvents(eventTriples([stored])), [stored]);
  const events = [
    toStored(api('2', '2026-12-07T02:00:00Z'), now),
    toStored(api('1', '2026-12-06T02:00:00Z'), now),
    toStored(api('3', '2026-12-04T02:00:00Z', STATUS.COMPLETED), now),
  ];
  // The earliest still to come.
  assert.equal(nextEvent(events, now)?.id, '1');
  // One under way beats one to come; a scheduled one nobody started falls off three hours after its start.
  assert.equal(nextEvent([...events, toStored(api('4', '2026-12-05T19:00:00Z', STATUS.ACTIVE), now)], now)?.id, '4');
  const stale = toStored(api('5', new Date(now.getTime() - STALE_MS - 1).toISOString()), now);
  const fresh = toStored(api('6', new Date(now.getTime() - STALE_MS + 60_000).toISOString()), now);
  assert.equal(nextEvent([stale, ...events], now)?.id, '1');
  assert.equal(nextEvent([fresh, ...events], now)?.id, '6');
  assert.equal(nextEvent([], now), null);
});

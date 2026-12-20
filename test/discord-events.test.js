import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toStored, nextEvent, coverUrl, eventLink, fetchGuildEvents, STATUS, STALE_MS } from '../src/lib/server/discord/events.js';
import { untilText, fmtInstant } from '../src/lib/format.js';

const now = new Date('2026-12-06T18:00:00Z');
const api = (over = {}) => ({
  id: '1234', guild_id: '99', name: 'Round 6 · Road Atlanta', description: 'Fast Four, 7:30 PM PT.\r\nPractice from 7.',
  scheduled_start_time: '2026-12-10T03:30:00+00:00', scheduled_end_time: null, status: STATUS.SCHEDULED,
  entity_type: 3, entity_metadata: { location: 'iRacing' }, image: 'abc123', user_count: 14, recurrence_rule: null, ...over,
});
const stored = (over = {}) => ({ _id: 'x', status: STATUS.SCHEDULED, startsAt: new Date('2026-12-10T03:30:00Z'), ...over });

test('an API event is stored with its start as a date, its place and its cover', () => {
  const d = toStored(api(), now);
  assert.equal(d._id, '1234');
  assert.equal(d.startsAt.toISOString(), '2026-12-10T03:30:00.000Z');
  assert.equal(d.endsAt, null);
  assert.equal(d.location, 'iRacing');
  assert.equal(d.image, 'https://cdn.discordapp.com/guild-events/1234/abc123.png?size=1024');
  assert.equal(d.recurring, false);
  assert.equal(d.fetchedAt, now);
});

test('a voice-channel event has no place and no cover without an image', () => {
  const d = toStored(api({ entity_type: 2, entity_metadata: null, channel_id: '5', image: null, recurrence_rule: { frequency: 2 } }), now);
  assert.equal(d.location, '');
  assert.equal(d.image, null);
  assert.equal(d.recurring, true);
  assert.equal(coverUrl({ id: '1', image: null }), null);
});

test('the next event is the earliest still to come', () => {
  const a = stored({ _id: 'a', startsAt: new Date('2026-12-20T03:30:00Z') });
  const b = stored({ _id: 'b', startsAt: new Date('2026-12-10T03:30:00Z') });
  assert.equal(nextEvent([a, b], now)?._id, 'b');
  assert.equal(nextEvent([], now), null);
});

test('one under way beats one to come, whatever their starts', () => {
  const soon = stored({ _id: 'soon', startsAt: new Date('2026-12-06T18:30:00Z') });
  const live = stored({ _id: 'live', status: STATUS.ACTIVE, startsAt: new Date('2026-12-06T17:00:00Z') });
  assert.equal(nextEvent([soon, live], now)?._id, 'live');
});

test('a scheduled event nobody started drops off a few hours after its start; completed and cancelled never show', () => {
  const justPast = stored({ _id: 'past', startsAt: new Date(now.getTime() - STALE_MS + 60_000) });
  const longPast = stored({ _id: 'old', startsAt: new Date(now.getTime() - STALE_MS - 60_000) });
  const done = stored({ _id: 'done', status: STATUS.COMPLETED, startsAt: new Date('2026-12-10T03:30:00Z') });
  const off = stored({ _id: 'off', status: STATUS.CANCELED, startsAt: new Date('2026-12-10T03:30:00Z') });
  assert.equal(nextEvent([longPast, justPast, done, off], now)?._id, 'past');
  assert.equal(nextEvent([longPast, done, off], now), null);
});

test('the event link is the invite opening on the event', () => {
  assert.match(eventLink('1234'), /^https:\/\/discord\.gg\/\w+\?event=1234$/);
});

test('fetching sends the bot token; a refusal says what to check', async () => {
  let seen;
  const ok = async (url, init) => { seen = { url, init }; return { ok: true, status: 200, json: async () => [api()] }; };
  const list = await fetchGuildEvents({ fetch: ok, token: 'T', guildId: '99' });
  assert.equal(list.length, 1);
  assert.equal(seen.url, 'https://discord.com/api/v10/guilds/99/scheduled-events');
  assert.equal(seen.init.headers.Authorization, 'Bot T');
  assert.match(seen.init.headers['User-Agent'], /^DiscordBot \(/);
  const denied = async () => ({ ok: false, status: 401 });
  await assert.rejects(fetchGuildEvents({ fetch: denied, token: 'T', guildId: '99' }), /HTTP 401 .*bot in the server/);
});

test('the countdown reads a gap in milliseconds; an instant renders in the league zone by default', () => {
  assert.equal(untilText(3 * 24 * 3600_000), 'in 3 days');
  assert.equal(untilText(90 * 60_000), 'in 2 hours');
  assert.equal(untilText(-1), null);
  assert.equal(untilText(8 * 24 * 3600_000), null);
  assert.equal(fmtInstant('2026-12-10T03:30:00Z'), 'Wed, Dec 9, 7:30 PM PST');
  assert.equal(fmtInstant('2026-12-10T03:30:00Z', 'Not/AZone'), 'Wed, Dec 9, 7:30 PM PST');
  assert.equal(fmtInstant('nope'), '');
});

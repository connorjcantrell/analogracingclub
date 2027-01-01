// Inviting a driver over Discord: the bot's direct message, and the invitation
// made whether or not the message goes. The Discord API is a fake fetch.
import './helpers/accounts-env.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuth, migrate } from '../src/lib/server/account/auth.js';
import { INVITATION_DAYS, findInvitation } from '../src/lib/server/account/invitations.js';
import { invitationMessage, sendDirectMessage } from '../src/lib/server/discord/dm.js';
import { inviteOnDiscord } from '../src/lib/server/discord/invite.js';

const auth = createAuth({ file: join(mkdtempSync(join(tmpdir(), 'arc-invite-')), 'accounts.sqlite'), secret: 'test-only-secret-test-only-secret-000', baseURL: 'http://localhost', logger: { disabled: true } });
await migrate(auth);

/** A Discord that records its calls; `cannotDm` answers the message with 50007. */
const fakeDiscord = ({ cannotDm = false } = {}) => {
  const calls = [];
  const f = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), auth: init.headers.Authorization, body });
    if (String(url).endsWith('/users/@me/channels')) return Response.json({ id: 'chan1' });
    return cannotDm ? Response.json({ code: 50007, message: 'Cannot send messages to this user' }, { status: 403 }) : Response.json({ id: 'msg1' });
  };
  return { f, calls };
};

test('the message greets the driver by first name and gives the link and how long it lasts', () => {
  const text = invitationMessage({ name: 'Connor Cantrell', link: 'https://x.test/join/abc', days: 14 });
  assert.match(text, /^Hi Connor, you're invited/);
  assert.ok(text.includes('https://x.test/join/abc'));
  assert.match(text, /lasts 14 days/);
});

test('the bot opens a DM channel and posts in it, mentioning no one', async () => {
  const { f, calls } = fakeDiscord();
  await sendDirectMessage('12345678', 'hello', { fetch: f, token: 'tok' });
  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.endsWith('/users/@me/channels'));
  assert.deepEqual(calls[0].body, { recipient_id: '12345678' });
  assert.ok(calls[1].url.endsWith('/channels/chan1/messages'));
  assert.equal(calls[1].auth, 'Bot tok');
  assert.deepEqual(calls[1].body.allowed_mentions, { parse: [] });
  await assert.rejects(sendDirectMessage('1', 'x', { fetch: f, token: '' }), /DISCORD_BOT_TOKEN/);
});

test('a driver with a linked Discord member is invited by message, with a link that works once', async () => {
  const { f, calls } = fakeDiscord();
  const send = (id, text) => sendDirectMessage(id, text, { fetch: f, token: 'tok' });
  const r = await inviteOnDiscord(auth, { driver: { custId: 501, displayName: 'Ada Lovelace' }, links: new Map([[501, '99887766']]), origin: 'https://club.test', send });
  assert.deepEqual(r.dm, { sent: true });
  assert.equal(calls[0].body.recipient_id, '99887766');
  assert.ok(calls[1].body.content.includes(r.link));
  assert.match(r.link, /^https:\/\/club\.test\/join\//);
  assert.equal(findInvitation(auth, r.invitation.token).driverId, 501);
  assert.equal(INVITATION_DAYS, 14);
});

test('when the message cannot be sent the invitation still stands and the link is handed back', async () => {
  const { f } = fakeDiscord({ cannotDm: true });
  const send = (id, text) => sendDirectMessage(id, text, { fetch: f, token: 'tok' });
  const r = await inviteOnDiscord(auth, { driver: { custId: 502, displayName: 'Grace Hopper' }, links: new Map([[502, '11112222']]), origin: 'https://club.test', send });
  assert.equal(r.dm.sent, false);
  assert.equal(r.dm.blocked, true);
  assert.match(r.dm.error, /direct messages/);
  assert.equal(findInvitation(auth, r.invitation.token).driverId, 502);
});

test('a driver with no approved Discord link is refused and no invitation is made', async () => {
  const send = async () => assert.fail('nothing should be sent');
  await assert.rejects(inviteOnDiscord(auth, { driver: { custId: 503, displayName: 'No Link' }, links: new Map(), origin: 'https://club.test', send }), /not linked to a Discord member/);
});

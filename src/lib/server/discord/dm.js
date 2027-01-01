// Direct messages from the ARC Bot (https://analogracingclub.com/concept/arc-bot). Used to send a driver their invitation
// link (see ./invite.js): the bot opens a DM channel with the Discord user
// the admin has linked to the driver, and posts the link there. Only
// DISCORD_BOT_TOKEN is needed, and the bot must share a server with the user
// (it does: the club's). A user who has turned off direct messages from
// server members cannot be reached, and Discord says so (error 50007).
import { DISCORD_BOT_TOKEN, SITE_ORIGIN } from '../config.js';
import { API } from './events.js';

export const dmConfigured = () => Boolean(DISCORD_BOT_TOKEN);

/** Discord's error code for "Cannot send messages to this user". */
const CANNOT_DM = 50007;

const headers = (token) => ({
  Authorization: `Bot ${token}`, 'User-Agent': `DiscordBot (${SITE_ORIGIN}, 1.0)`, Accept: 'application/json', 'Content-Type': 'application/json',
});

/** Pure. What the invitation DM says. `name` is the driver's name, `days` how long the link works. */
export function invitationMessage({ name, link, days }) {
  const first = String(name ?? '').trim().split(/\s+/)[0];
  return [
    `${first ? `Hi ${first}, you` : 'You'}'re invited to make your account on analogracingclub.com.`,
    'Open this link and choose your own email address and password:',
    link,
    `It works once and lasts ${days} days. It is yours alone: please don't share it.`,
  ].join('\n');
}

async function call(f, url, body, token) {
  const res = await f(url, { method: 'POST', headers: headers(token), body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  if (res.ok) return res.json();
  const err = await res.json().catch(() => null);
  const e = new Error(err?.code === CANNOT_DM
    ? 'their Discord settings do not allow direct messages from server members'
    : `Discord: HTTP ${res.status}${err?.message ? ` (${err.message})` : ''}`);
  e.blocked = err?.code === CANNOT_DM;
  throw e;
}

/** Send a direct message to a Discord user. Throws an error fit to show when it cannot be sent (`blocked` set when they do not take DMs). */
export async function sendDirectMessage(userId, content, { fetch: f = fetch, token = DISCORD_BOT_TOKEN } = {}) {
  if (!token) throw new Error('DISCORD_BOT_TOKEN is not set');
  const channel = await call(f, `${API}/users/@me/channels`, { recipient_id: String(userId) }, token);
  // No mention in a DM should notify anyone else, and a link needs no preview.
  await call(f, `${API}/channels/${encodeURIComponent(channel.id)}/messages`, { content, allowed_mentions: { parse: [] }, flags: 4 }, token);
}

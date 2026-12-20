import crypto from 'node:crypto';

// Central runtime config from the environment, with dev-friendly defaults.
// In the Compose stack, MONGO_URL is mongodb://mongo:27017; locally it defaults
// to a Mongo published on localhost.
export const PORT = Number(process.env.PORT ?? 8004);
export const MONGO_URL = process.env.MONGO_URL ?? 'mongodb://localhost:27017';
export const MONGO_DB = process.env.MONGO_DB ?? 'arc';

// Admin auth, in order of precedence (see requireAdmin):
//   1. Cloudflare Access — set both CF_ACCESS_* and the edge handles login
//      (GitHub via the Zero Trust IdP); the app verifies the forwarded JWT.
//   2. Password login — ADMIN_PASSWORD set, Access unset.
//   3. Dev mode — neither set: admin is permitted ONLY for loopback requests.
export const CF_ACCESS_TEAM_DOMAIN = process.env.CF_ACCESS_TEAM_DOMAIN ?? ''; // e.g. connorcantrell.cloudflareaccess.com
export const CF_ACCESS_AUD = process.env.CF_ACCESS_AUD ?? ''; // Access application audience tag
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
// Signs the admin session cookie. Without a configured secret a random one is
// generated per process, so a restart invalidates every session.
export const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
export const SESSION_TTL_MS = Number(process.env.SESSION_TTL_HOURS ?? 24 * 7) * 60 * 60 * 1000;

export const UPLOAD_MAX_BYTES = Number(process.env.UPLOAD_MAX_BYTES ?? 5_000_000); // 5 MB

// How often the YouTube channels are re-read for new race videos; 0 turns the
// background poll off (the admin's "Check now" button still works).
export const VIDEO_POLL_MINUTES = Number(process.env.VIDEO_POLL_MINUTES ?? 30);

// The site's public origin, for links in what the app posts elsewhere (the
// Discord webhook's embeds). Compose sets ORIGIN for SvelteKit's own use.
export const SITE_ORIGIN = (process.env.ORIGIN ?? 'https://analogracingclub.com').replace(/\/$/, '');
// The Discord webhook each uploaded result is posted to (see
// src/lib/server/discord); empty turns posting off.
export const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL ?? '';
// A bot in the club's server, and the server's id, for reading its scheduled
// events onto the homepage (see src/lib/server/discord/events.js); either
// empty turns that off. The bot needs no permissions, only membership.
export const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN ?? '';
export const DISCORD_GUILD_ID = process.env.DISCORD_GUILD_ID ?? '';

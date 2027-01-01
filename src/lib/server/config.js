import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// Central runtime config from the environment, with dev-friendly defaults.
//
// In the Compose stack every value arrives in the environment. `npm run dev`
// and the command-line tools run outside Compose, so outside production the
// graph and store settings fall back to the project's .env: the same file
// Compose reads, so the file store's keys are written down once. ARC_ENV_FILE
// names another file to read instead, such as .env.test (`npm run dev:test`),
// which keeps the values for local testing apart from the real ones.
const local = (() => {
  if (process.env.NODE_ENV === 'production') return {};
  try { return parseEnv(readFileSync(join(process.cwd(), process.env.ARC_ENV_FILE ?? '.env'), 'utf8')); } catch { return {}; }
})();
const env = (name, fallback) => process.env[name] ?? (local[name] || undefined) ?? fallback;

export const PORT = Number(process.env.PORT ?? 8004);

// The site's public address, for links the site hands out (the Discord
// posts). ORIGIN is what SvelteKit and Better Auth read too.
export const SITE_ORIGIN = env('ORIGIN', 'https://analogracingclub.com');

// The graph (see ./graph): one Fluree ledger holds every fact. In the Compose
// stack Fluree is http://fluree:8090; locally it defaults to a Fluree
// published on localhost (see docker-compose.dev.yml).
export const FLUREE_URL = env('FLUREE_URL', 'http://localhost:8090');
export const FLUREE_LEDGER = env('FLUREE_LEDGER', 'arc:main');

// The file store (see ./store): original files, kept unchanged, behind the S3
// API. In the Compose stack it is VersityGW at http://store:7070. The keys
// are the store's own root keys, set in .env and never committed.
export const STORE_ENDPOINT = env('STORE_ENDPOINT', 'http://localhost:7070');
export const STORE_ACCESS_KEY = env('STORE_ACCESS_KEY', '');
export const STORE_SECRET_KEY = env('STORE_SECRET_KEY', '');
export const STORE_REGION = env('STORE_REGION', 'us-east-1');

// Accounts (see ./account): Better Auth keeps every account, with its hashed
// password, in one SQLite file. Its own settings are read straight from the
// environment: BETTER_AUTH_SECRET signs the session cookie (required in
// production) and ORIGIN is the site's public address.
// A test file (ARC_ENV_FILE) may name an accounts file of its own; the project's .env is not asked,
// because there the line is meant for the Compose stack.
export const ACCOUNTS_DB = process.env.ACCOUNTS_DB ?? (process.env.ARC_ENV_FILE ? local.ACCOUNTS_DB : undefined) ?? join(process.cwd(), 'data', 'accounts.sqlite');
export const AUTH_SECRET = env('BETTER_AUTH_SECRET', undefined);

// TEST_SEED=1 (in .env.test) has the dev server put the test set from data/
// into an empty graph at start (see ./demo). The built site never does.
export const TEST_SEED = process.env.NODE_ENV !== 'production' && env('TEST_SEED') === '1';

// Test accounts for the dev server (see ./account/test-accounts.js): an admin
// and a driver account, made at start when these are set. The built site never
// reads them.
export const TEST_ACCOUNTS = process.env.NODE_ENV === 'production' ? null : {
  adminEmail: env('TEST_ADMIN_EMAIL'), adminDriverId: env('TEST_ADMIN_DRIVER_ID'),
  driverEmail: env('TEST_DRIVER_EMAIL'), driverId: env('TEST_DRIVER_ID'),
  password: env('TEST_ACCOUNT_PASSWORD'),
};

// Race videos (see ./videos): how often the followed YouTube channels are
// read, in minutes. 0 turns the background poll off; the admin's "Check now"
// still reads them.
export const VIDEO_POLL_MINUTES = Number(env('VIDEO_POLL_MINUTES', 30));

// Discord (see ./discord). The webhook each uploaded event's summary is
// posted to (Server Settings -> Integrations -> Webhooks); empty turns posting
// off, and the admin's Discord button says so. The bot token and server id
// read the server's scheduled events for the homepage's "Next race" banner
// (a bot that is a member of the server, no permissions needed); with either
// empty the banner shows the season as it stands.
export const DISCORD_WEBHOOK_URL = env('DISCORD_WEBHOOK_URL', '');
export const DISCORD_BOT_TOKEN = env('DISCORD_BOT_TOKEN', '');
export const DISCORD_GUILD_ID = env('DISCORD_GUILD_ID', '');
// The "Good Company" role the same bot keeps in step with the season's
// incident rates (see ./discord/roles.js); it needs Manage Roles for that.
// Empty, the role is left alone.
export const DISCORD_GOOD_COMPANY_ROLE_ID = env('DISCORD_GOOD_COMPANY_ROLE_ID', '');

// The concept graph (see ./concepts): the club's vocabulary, kept in Rune and
// loaded into the graph when the app starts. This is where Rune serves the
// whole graph as Turtle. From inside a container, 127.0.0.1 is the container:
// name the machine Rune runs on (http://host.docker.internal:7863/... on Docker Desktop).
export const CONCEPTS_URL = env('CONCEPTS_URL', 'http://127.0.0.1:7863/g/analog-racing-club/export.ttl');

export const UPLOAD_MAX_BYTES = Number(process.env.UPLOAD_MAX_BYTES ?? 5_000_000); // 5 MB

// Cloudflare Access in front of the admin area (see ./account/access.js): the
// Zero Trust team domain and the Access application's audience tag. Set both
// and /admin opens only to a visitor Access has signed in (GitHub, with its
// two-factor sign-in) whose email address belongs to an account holding the
// admin privilege. Unset, the admin area is gated by the account's own sign-in alone.
export const CF_ACCESS_TEAM_DOMAIN = env('CF_ACCESS_TEAM_DOMAIN', ''); // e.g. example.cloudflareaccess.com
export const CF_ACCESS_AUD = env('CF_ACCESS_AUD', '');

// Email (see ./mail): sent through Cloudflare Email Sending with an API token
// holding "Email Sending Write", from an address on a domain onboarded to it.
// With any of the three empty the site sends nothing, and password resets by
// email are off.
export const CLOUDFLARE_ACCOUNT_ID = env('CLOUDFLARE_ACCOUNT_ID', '');
export const CLOUDFLARE_EMAIL_TOKEN = env('CLOUDFLARE_EMAIL_TOKEN', '');
export const MAIL_FROM = env('MAIL_FROM', ''); // e.g. "Analog Racing Club <noreply@analogracingclub.com>"

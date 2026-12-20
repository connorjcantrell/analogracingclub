import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// Central runtime config from the environment, with dev-friendly defaults.
//
// In the Compose stack every value arrives in the environment. `npm run dev`
// and the command-line tools run outside Compose, so outside production the
// graph and store settings fall back to the project's .env: the same file
// Compose reads, so the file store's keys are written down once.
const local = (() => {
  if (process.env.NODE_ENV === 'production') return {};
  try { return parseEnv(readFileSync(join(process.cwd(), '.env'), 'utf8')); } catch { return {}; }
})();
const env = (name, fallback) => process.env[name] ?? (local[name] || undefined) ?? fallback;

export const PORT = Number(process.env.PORT ?? 8004);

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
export const ACCOUNTS_DB = process.env.ACCOUNTS_DB ?? join(process.cwd(), 'data', 'accounts.sqlite');

// The concept graph (see ./concepts): the club's vocabulary, loaded into the
// graph when the app starts.
export const CONCEPTS_FILE = process.env.CONCEPTS_FILE ?? join(process.cwd(), 'vocab', 'concepts.ttl');

export const UPLOAD_MAX_BYTES = Number(process.env.UPLOAD_MAX_BYTES ?? 5_000_000); // 5 MB

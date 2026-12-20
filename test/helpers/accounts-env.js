// Import this first in a test that goes through the site's own account
// module: it points the site at a fresh accounts file in the temp folder
// before anything reads the setting, so no test touches a real account. The
// secret is a throwaway test value.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ACCOUNTS_DB = join(mkdtempSync(join(tmpdir(), 'arc-site-accounts-')), 'accounts.sqlite');
process.env.BETTER_AUTH_SECRET = 'test-only-secret-test-only-secret-000';
process.env.BETTER_AUTH_URL = 'http://arc.test';

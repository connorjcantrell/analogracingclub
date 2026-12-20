import { createAccount, listAccounts } from './auth.js';

// Test accounts for the dev server: an admin and a driver account, named by
// TEST_ADMIN_EMAIL and TEST_DRIVER_EMAIL with one password for both
// (TEST_ACCOUNT_PASSWORD), usually from .env.test. They are made once, when
// the accounts file is first opened, and left alone after that. Each can be
// linked to a driver by iRacing customer id (TEST_ADMIN_DRIVER_ID,
// TEST_DRIVER_ID). The built site never does this: see TEST_ACCOUNTS in
// ../config.js.

/** Make the test accounts that do not exist yet. Returns the email addresses it made. */
export async function ensureTestAccounts(auth, settings) {
  if (!settings?.password) return [];
  const have = new Set((await listAccounts(auth)).map((a) => String(a.email).toLowerCase()));
  const made = [];
  for (const [email, admin, driverId] of [[settings.adminEmail, true, settings.adminDriverId], [settings.driverEmail, false, settings.driverId]]) {
    if (!email || have.has(String(email).toLowerCase())) continue;
    await createAccount(auth, { email, password: settings.password, admin, driverId: driverId ? Number(driverId) : null });
    made.push(email);
  }
  if (made.length) console.log(`  Test accounts made: ${made.join(', ')} (password: TEST_ACCOUNT_PASSWORD)`);
  return made;
}

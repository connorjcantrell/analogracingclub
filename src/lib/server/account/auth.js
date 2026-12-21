import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { betterAuth } from 'better-auth';
import { admin } from 'better-auth/plugins';
import { getMigrations } from 'better-auth/db/migration';
import { ACCOUNTS_DB } from '../config.js';

// Accounts: one sign-in for every user, an email address and a password, kept
// by Better Auth in a SQLite file of its own (ACCOUNTS_DB). Passwords are
// stored hashed, and nothing about sign-in is written to the graph. There is
// no public sign-up: the admin's account is made with `npm run account` (see
// ./cli.js), and a driver's by an invitation from the admin (see
// ./invitations.js).
//
// A privilege is something an account is allowed to do on the site. Better
// Auth keeps it as the account's role; admin is the only privilege for now.
export const PRIVILEGES = ['admin'];

/** How long a password-reset link works, in seconds (see ../mail RESET_HOURS). */
export const RESET_TOKEN_SECONDS = 60 * 60;

/**
 * A Better Auth instance over one accounts file. The site adds its SvelteKit
 * cookie plugin (see ./site.js); the command line and the tests use it bare.
 *
 * `onResetLink({ email, name, link, hours })` delivers a password-reset link
 * (the site mails it, see ../mail). Without one a reset request fails, and
 * the pages say resets are not set up.
 */
export function createAuth({ file = ACCOUNTS_DB, plugins = [], onResetLink = null, ...options } = {}) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  // Better Auth only logs a failure to deliver the link; it is kept here so
  // requestReset can report it to the page instead of claiming the mail went.
  const reset = { error: null };
  const auth = betterAuth({
    // The site's public address. SvelteKit already needs ORIGIN behind the
    // proxy, so the same variable serves both; unset, it is read off each request.
    baseURL: process.env.BETTER_AUTH_URL ?? process.env.ORIGIN,
    database: db,
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      // A forgotten password: the account asks at /forgot-password, the link
      // leads to /reset-password/<token>, and a new password signs the account
      // out everywhere else. The link is built here, on the site's own origin,
      // rather than Better Auth's own callback route.
      resetPasswordTokenExpiresIn: RESET_TOKEN_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url, token }) => {
        try {
          if (!onResetLink) throw new Error('password resets by email are not set up (see MAIL_FROM in .env.example)');
          const link = `${new URL(url).origin}/reset-password/${encodeURIComponent(token)}`;
          await onResetLink({ email: user.email, name: user.name ?? null, link, hours: RESET_TOKEN_SECONDS / 3600 });
        } catch (e) {
          reset.error = e;
          throw e;
        }
      },
    },
    // A driver account is an account linked to one driver in the driver
    // registry, by the driver's iRacing customer id. Only the server sets it.
    user: { additionalFields: { driverId: { type: 'number', required: false, input: false } } },
    // Behind Cloudflare and Caddy the visitor's address arrives in a header.
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip', 'x-forwarded-for'] } },
    ...options,
    plugins: [admin(), ...plugins],
  });
  files.set(auth, db);
  resets.set(auth, reset);
  return auth;
}

// The accounts file behind each Better Auth instance, for the club's own tables (see ./invitations.js).
const files = new WeakMap();
export const fileOf = (auth) => files.get(auth);
// The last failure to deliver a reset link, per instance (see requestReset).
const resets = new WeakMap();

/**
 * Ask for a password-reset link for an address. Resolves whether or not an
 * account exists for it (the caller must not tell the two apart). Throws
 * when the address is malformed (a 4xx from Better Auth) or when the link
 * could not be delivered.
 */
export async function requestReset(auth, email, headers = undefined) {
  const state = resets.get(auth);
  state.error = null;
  await auth.api.requestPasswordReset({ body: { email: String(email ?? '').trim() }, ...(headers ? { headers } : {}) });
  if (state.error) throw state.error;
}

/**
 * Create Better Auth's tables in a new accounts file, or add what a newer
 * version needs, then the club's own: a driver has at most one account, and
 * invitations are kept beside the accounts they lead to.
 */
export async function migrate(auth) {
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
  fileOf(auth).exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS user_driver ON user (driverId) WHERE driverId IS NOT NULL;
    CREATE TABLE IF NOT EXISTS invitation (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tokenHash TEXT NOT NULL UNIQUE,
      driverId INTEGER NOT NULL,
      createdAt TEXT NOT NULL,
      expiresAt TEXT NOT NULL,
      usedAt TEXT,
      accountId TEXT
    );
  `);
}

/** The privileges a Better Auth role stands for; a role the club does not know grants nothing. */
export const privilegesOf = (role) =>
  String(role ?? '').split(',').map((r) => r.trim()).filter((r) => PRIVILEGES.includes(r));

const toAccount = (user) => ({
  id: user.id, email: user.email, name: user.name ?? null, privileges: privilegesOf(user.role),
  // The driver this account is linked to (an iRacing customer id), or null.
  driverId: user.driverId == null ? null : Number(user.driverId),
});

/** The account behind a Better Auth session, in the club's terms; null when nobody is signed in. */
export const accountOf = (session) => (session?.user ? toAccount(session.user) : null);

/** Whether an account holds a privilege. */
export const holds = (account, privilege) => Boolean(account?.privileges?.includes(privilege));

// Better Auth applies its length limits at public sign-up, which is switched
// off here, so accounts made or changed on the server are checked the same way.
function checkPassword(ctx, password) {
  const { minPasswordLength: min, maxPasswordLength: max } = ctx.password.config;
  if (typeof password !== 'string' || password.length < min) throw new Error(`a password needs at least ${min} characters`);
  if (password.length > max) throw new Error(`a password can be at most ${max} characters`);
}

const driverNumber = (driverId) => {
  const n = Number(driverId);
  if (!Number.isInteger(n) || n <= 0) throw new Error('a driver is named by their iRacing customer id');
  return n;
};

/** The account linked to a driver, or null. */
export async function accountOfDriver(auth, driverId) {
  return (await listAccounts(auth)).find((a) => a.driverId === Number(driverId)) ?? null;
}

async function checkFree(auth, driverId, exceptAccountId = null) {
  const holder = await accountOfDriver(auth, driverId);
  if (holder && holder.id !== exceptAccountId) throw new Error('that driver already has an account');
}

/**
 * Make an account. `driverId` links it to a driver. Throws a message fit to
 * show when the email is taken, the password is too short or the driver
 * already has an account.
 */
export async function createAccount(auth, { email, password, name = null, admin: isAdmin = false, driverId = null }) {
  const ctx = await auth.$context;
  checkPassword(ctx, password);
  const address = String(email ?? '').trim();
  const driver = driverId == null ? null : driverNumber(driverId);
  if (driver != null) await checkFree(auth, driver);
  try {
    const { user } = await auth.api.createUser({
      body: { email: address, password, name: name || address, role: isAdmin ? 'admin' : 'user', ...(driver != null ? { data: { driverId: driver } } : {}) },
    });
    return toAccount(user);
  } catch (e) {
    throw new Error(e?.body?.message ?? e?.message ?? 'the account could not be made');
  }
}

/** Link an account to a driver, or with null unlink it. A driver has at most one account. */
export async function linkDriver(auth, accountId, driverId) {
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.findUserById(accountId);
  if (!user) throw new Error('no such account');
  const driver = driverId == null || driverId === '' ? null : driverNumber(driverId);
  if (driver != null) await checkFree(auth, driver, accountId);
  return toAccount(await ctx.internalAdapter.updateUser(accountId, { driverId: driver }));
}

/** Remove an account and sign it out everywhere. */
export async function removeAccount(auth, accountId) {
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.findUserById(accountId);
  if (!user) throw new Error('no such account');
  await ctx.internalAdapter.deleteUserSessions(accountId);
  await ctx.internalAdapter.deleteUser(accountId);
  return toAccount(user);
}

/** Give an account a new password and sign it out everywhere. */
export async function setPassword(auth, email, password) {
  const ctx = await auth.$context;
  checkPassword(ctx, password);
  const found = await ctx.internalAdapter.findUserByEmail(String(email ?? '').trim().toLowerCase());
  if (!found) throw new Error(`no account for ${email}`);
  await ctx.internalAdapter.updatePassword(found.user.id, await ctx.password.hash(password));
  await ctx.internalAdapter.deleteUserSessions(found.user.id);
  return toAccount(found.user);
}

/** The account with an email address, or null. */
export async function accountByEmail(auth, email) {
  const ctx = await auth.$context;
  const found = await ctx.internalAdapter.findUserByEmail(String(email ?? '').trim().toLowerCase());
  return found ? toAccount(found.user) : null;
}

/** Whether a password-reset token is known and still in date. */
export async function resetTokenValid(auth, token) {
  if (!token) return false;
  const ctx = await auth.$context;
  const v = await ctx.internalAdapter.findVerificationValue(`reset-password:${token}`);
  return Boolean(v && new Date(v.expiresAt) > new Date());
}

/** Every account, without anything secret. */
export async function listAccounts(auth) {
  const ctx = await auth.$context;
  return (await ctx.internalAdapter.listUsers()).map(toAccount);
}

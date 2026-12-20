// Invitations: how a driver gets an account. There is no public sign-up,
// because an account linked to a driver places that driver's stake points in
// polls, and nobody should be able to claim another driver. The admin makes
// an invitation for one driver and passes them its link. The link works
// once: the driver opens it, chooses their own email address and password,
// and the account that results is linked to them.
//
// Only a hash of the link's token is kept, so the accounts file never holds
// a working link. Invitations live in the accounts file, beside the accounts
// they lead to, and never in the graph.
import { createHash, randomBytes } from 'node:crypto';
import { accountOfDriver, createAccount, fileOf } from './auth.js';

/** How long an invitation's link works. */
export const INVITATION_DAYS = 14;

const hashOf = (token) => createHash('sha256').update(String(token ?? '')).digest('hex');
const statusOf = (row, now) => (row.usedAt ? 'used' : new Date(row.expiresAt) <= now ? 'expired' : 'open');
const view = (row, now) => ({
  id: row.id, driverId: row.driverId, createdAt: row.createdAt, expiresAt: row.expiresAt, usedAt: row.usedAt ?? null,
  accountId: row.accountId ?? null, status: statusOf(row, now),
});

/**
 * Invite a driver. Returns the invitation with its `token`, which is shown
 * once and never stored. An earlier unused invitation for the same driver
 * stops working, so one link per driver is live at a time.
 */
export async function createInvitation(auth, { driverId, now = new Date() }) {
  const driver = Number(driverId);
  if (!Number.isInteger(driver) || driver <= 0) throw new Error('a driver is named by their iRacing customer id');
  if (await accountOfDriver(auth, driver)) throw new Error('that driver already has an account');
  const db = fileOf(auth);
  db.prepare('DELETE FROM invitation WHERE driverId = ? AND usedAt IS NULL').run(driver);
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + INVITATION_DAYS * 86_400_000).toISOString();
  const { lastInsertRowid } = db.prepare('INSERT INTO invitation (tokenHash, driverId, createdAt, expiresAt) VALUES (?, ?, ?, ?)')
    .run(hashOf(token), driver, now.toISOString(), expiresAt);
  return { id: Number(lastInsertRowid), driverId: driver, expiresAt, token };
}

/** The open invitation a link's token names, or null when the link is unknown, used or expired. */
export function findInvitation(auth, token, now = new Date()) {
  const row = fileOf(auth).prepare('SELECT * FROM invitation WHERE tokenHash = ?').get(hashOf(token));
  return row && statusOf(row, now) === 'open' ? view(row, now) : null;
}

/**
 * Accept an invitation: make the driver's account with the email address and
 * password they chose. A link that is unknown, used or expired is refused,
 * and one that fails for another reason (a taken email, a short password)
 * still works afterwards.
 */
export async function acceptInvitation(auth, token, { email, password, name = null, now = new Date() }) {
  const invitation = findInvitation(auth, token, now);
  if (!invitation) throw new Error('this invitation link is not valid any more');
  const account = await createAccount(auth, { email, password, name, driverId: invitation.driverId });
  fileOf(auth).prepare('UPDATE invitation SET usedAt = ?, accountId = ? WHERE id = ?').run(now.toISOString(), account.id, invitation.id);
  return account;
}

/** Every invitation, newest first, without anything secret. */
export function listInvitations(auth, now = new Date()) {
  return fileOf(auth).prepare('SELECT * FROM invitation ORDER BY id DESC').all().map((row) => view(row, now));
}

/** Withdraw an invitation that has not been used. Returns whether there was one. */
export function revokeInvitation(auth, id) {
  return fileOf(auth).prepare('DELETE FROM invitation WHERE id = ? AND usedAt IS NULL').run(Number(id)).changes > 0;
}

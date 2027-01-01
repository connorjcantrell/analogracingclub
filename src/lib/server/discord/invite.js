// Invite a driver over Discord: make the invitation (https://analogracingclub.com/concept/invitation,
// see ../account/invitations.js)
// and have the bot send its link to the Discord user the admin has linked to
// the driver (see ./links.js). The invitation is made whether or not the
// message gets through, because its link is shown once and only its hash is
// kept: when the DM fails the admin still gets the link to pass on.
import { createInvitation, INVITATION_DAYS } from '../account/invitations.js';
import { invitationMessage, sendDirectMessage } from './dm.js';

/**
 * `driver` is { custId, displayName }, `links` the Map custId → Discord user
 * id (loadLinks). Returns { invitation, link, dm: { sent, error? , blocked? } }.
 * Throws, before anything is made, when the driver has no approved link or
 * already has an account.
 */
export async function inviteOnDiscord(auth, { driver, links, origin, send = sendDirectMessage, now = new Date() }) {
  const userId = links.get(driver.custId);
  if (!userId) throw new Error('that driver is not linked to a Discord member: link them first');
  const invitation = await createInvitation(auth, { driverId: driver.custId, now });
  const link = `${origin}/join/${invitation.token}`;
  try {
    await send(userId, invitationMessage({ name: driver.displayName, link, days: INVITATION_DAYS }));
    return { invitation, link, dm: { sent: true } };
  } catch (e) {
    return { invitation, link, dm: { sent: false, error: e.message, blocked: Boolean(e.blocked) } };
  }
}

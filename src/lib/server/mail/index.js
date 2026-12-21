// Email the site sends: for now only the link that lets someone choose a new
// password (see ../account). Sent through Cloudflare's Email Sending REST API
// with an API token, so the Pi needs no mail server and no other vendor: the
// club's domain is already a Cloudflare zone. The sending domain must be
// onboarded to Email Sending (Compute & AI → Email Service → Email Sending
// → Onboard Domain), and the token needs the "Email Sending Write"
// permission. With any of the three settings empty nothing is sent and the
// pages that depend on it say so.
import { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_EMAIL_TOKEN, MAIL_FROM } from '../config.js';

export const API = 'https://api.cloudflare.com/client/v4';
/** How long a password-reset link works. */
export const RESET_HOURS = 1;

export const mailConfigured = () => Boolean(CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_EMAIL_TOKEN && MAIL_FROM);

/** Pure. "Analog Racing Club <noreply@example.com>" or a bare address, as the API wants it. */
export function parseFrom(s) {
  const m = /^\s*(?:"?([^"<]*?)"?\s*)?<([^<>]+)>\s*$/.exec(String(s ?? ''));
  if (!m) return { address: String(s ?? '').trim() };
  const name = m[1]?.trim();
  return name ? { address: m[2].trim(), name } : { address: m[2].trim() };
}

/**
 * Send one message to one address. Resolves to the API's result (message id
 * and the delivery lists); throws with the API's error on refusal.
 */
export async function sendMail({ to, subject, text, html }, { fetch: f = fetch, accountId = CLOUDFLARE_ACCOUNT_ID, token = CLOUDFLARE_EMAIL_TOKEN, from = MAIL_FROM } = {}) {
  const res = await f(`${API}/accounts/${encodeURIComponent(accountId)}/email/sending/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ from: parseFrom(from), to: [to], subject, text, html }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.success === false) {
    const e = body?.errors?.[0];
    throw new Error(`Email Sending: HTTP ${res.status}${e ? ` (${e.code}: ${e.message})` : ''}`);
  }
  return body?.result ?? null;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Pure. The password-reset message: subject, plain text and HTML. */
export function resetMail({ name, link, hours = RESET_HOURS }) {
  const span = `${hours} hour${hours === 1 ? '' : 's'}`;
  const hello = name ? `Hi ${name},` : 'Hi,';
  return {
    subject: 'Choose a new password for Analog Racing Club',
    text: `${hello}\n\nSomeone asked to reset the password of the Analog Racing Club account for this address. Choose a new one here:\n\n${link}\n\nThe link works for ${span} and once. If this was not you, nothing changes: ignore this message and your password stays as it is.\n\nAnalog Racing Club`,
    html: `<p>${esc(hello)}</p><p>Someone asked to reset the password of the Analog Racing Club account for this address. Choose a new one here:</p><p><a href="${esc(link)}">${esc(link)}</a></p><p>The link works for ${esc(span)} and once. If this was not you, nothing changes: ignore this message and your password stays as it is.</p><p>Analog Racing Club</p>`,
  };
}

/** What Better Auth calls with a fresh reset link (see ../account/auth.js). */
export const sendResetLink = ({ email, name, link, hours }) => sendMail({ to: email, ...resetMail({ name, link, hours }) });

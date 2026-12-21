// Sign-in throttle: after MAX_FAILS failed attempts from one address, refuse
// for LOCK_MS. Held in memory, so a restart clears it.
const MAX_FAILS = 10;
const LOCK_MS = 15 * 60 * 1000;
const fails = new Map(); // ip -> { count, until }

// The visitor's address: Cloudflare's header at the edge, the proxy's
// forwarded address behind Caddy, else the socket.
export function clientIp(event) {
  const h = event.request.headers;
  const fwd = h.get('cf-connecting-ip') || h.get('x-forwarded-for');
  return (fwd ? fwd.split(',')[0].trim() : null) || event.getClientAddress() || 'unknown';
}

export function loginLocked(ip) {
  const f = fails.get(ip);
  if (!f) return false;
  if (f.until && f.until > Date.now()) return true;
  if (f.until) fails.delete(ip);
  return false;
}

export function recordLogin(ip, ok) {
  if (ok) { fails.delete(ip); return; }
  const f = fails.get(ip) ?? { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= MAX_FAILS) { f.until = Date.now() + LOCK_MS; f.count = 0; }
  fails.set(ip, f);
}

// Password-reset emails: at most RESET_MAX requests from one address per
// LOCK_MS, so the site cannot be made to flood anyone's inbox.
const RESET_MAX = 5;
const resets = new Map(); // ip -> [when]

export function resetLimited(ip, now = Date.now()) {
  const recent = (resets.get(ip) ?? []).filter((t) => now - t < LOCK_MS);
  if (recent.length >= RESET_MAX) { resets.set(ip, recent); return true; }
  recent.push(now);
  resets.set(ip, recent);
  return false;
}

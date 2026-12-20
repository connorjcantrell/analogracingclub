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

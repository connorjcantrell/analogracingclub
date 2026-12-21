#!/usr/bin/env bash
# Point analogracingclub.com at this stack (port 8005) or back at the old one (port 8004).
# Only Caddy changes: the tunnel and DNS stay as they are. Run with sudo.
#
#   sudo scripts/cutover.sh          # -> 8005, the kg stack
#   sudo scripts/cutover.sh --back   # -> 8004, the old Mongo stack
#
# The old stack is left running either way, so switching back is this same command.
set -euo pipefail
PORT=8005; [ "${1:-}" = "--back" ] && PORT=8004
CADDYFILE=/etc/caddy/Caddyfile
REPO_CADDY="${REPO_CADDY:-/home/connor/github.com/connorjcantrell/connorcantrell.com/caddy/Caddyfile}"

cp "$CADDYFILE" "$CADDYFILE.bak-$(date +%F-%H%M)"
# Start from the repo's file (the source of truth), then set the port the club block proxies to.
awk -v port="$PORT" '
	/^http:\/\/analogracingclub\.com \{/ { inblock=1 }
	inblock && /reverse_proxy localhost:[0-9]+/ { sub(/localhost:[0-9]+/, "localhost:" port) }
	inblock && /^\}/ { inblock=0 }
	{ print }
' "$REPO_CADDY" > "$CADDYFILE.tmp"
"$(command -v caddy || echo /usr/local/bin/caddy)" validate --config "$CADDYFILE.tmp" >/dev/null
mv "$CADDYFILE.tmp" "$CADDYFILE"
systemctl reload caddy
sleep 1
code="$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: analogracingclub.com' http://localhost/)"
series="$(curl -s -H 'Host: analogracingclub.com' http://localhost/api/series | head -c 80)"
echo "analogracingclub.com -> localhost:$PORT  (HTTP $code; /api/series starts: $series)"

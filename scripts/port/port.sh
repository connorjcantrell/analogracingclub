#!/usr/bin/env bash
# Port the old site (MongoDB, main) to the new stack (the graph, kg), end to end:
#
#   scripts/port/port.sh [OUT]
#
# 1. export.sh reads the old site's database, photos and API answers into OUT (default ./port-export).
# 2. The photo files go into the new stack's round-images volume.
# 3. import.js runs inside the new stack's app container and writes the graph.
# 4. compare.js checks the new stack's answers against the old site's.
#
# The new stack must be deployed and running (scripts/deploy.sh, with DEST and APP_PORT of its own
# while the old site is still live). Nothing on the old site is changed; re-running is safe.
#   KG_DIR   the new stack's deploy dir   (default /srv/apps/analogracingclub-kg)
#   KG_URL   the new stack's address      (default http://localhost:8005)
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$(realpath -m "${1:-$SRC/port-export}")"
KG_DIR="${KG_DIR:-/srv/apps/analogracingclub-kg}"
KG_URL="${KG_URL:-http://localhost:8005}"
KG_PROJECT="$(basename "$KG_DIR")"

[ -f "$KG_DIR/docker-compose.yml" ] || { echo "error: no stack at $KG_DIR; deploy it first (DEST=$KG_DIR APP_PORT=8005 scripts/deploy.sh)" >&2; exit 1; }

"$SRC/scripts/port/export.sh" "$OUT"

echo "==> Photos -> volume ${KG_PROJECT}_round-images"
docker run --rm -v "$OUT/photos:/src:ro" -v "${KG_PROJECT}_round-images:/dst" alpine sh -c 'cp -a /src/. /dst/ && find /dst -type f | wc -l' | sed 's/^/   files now: /'

echo "==> Import (inside the app container)"
(cd "$KG_DIR" && docker compose run --rm --no-deps -v "$OUT:/port:ro" -v "$SRC/scripts/port:/port-bin:ro" app node /port-bin/import.js /port "${IMPORT_ARGS:-}")

echo "==> Compare with the old site"
node "$SRC/scripts/port/compare.js" "$OUT" "$KG_URL" || true

#!/usr/bin/env bash
# Deploy the Analog Racing Club stack (the app, Fluree and the file store) as a
# Docker Compose stack on the Orange Pi, behind the connorcantrell.com foundation (Caddy +
# Cloudflare Tunnel).
#
# Idempotent: safe to re-run (rebuilds + restarts; the fluree-data and
# store-data volumes are retained). Routing is handled separately by scripts/add-route.sh.
#
#   ./scripts/deploy.sh                        # deploy to /srv/apps/analogracingclub on port 8004
#   APP_PORT=8004 DEST=/srv/apps/analogracingclub ./scripts/deploy.sh
#
# Requires a `.env` next to this repo (synced into DEST on every deploy) or
# already in DEST, with BETTER_AUTH_SECRET (it signs the sign-in cookie) and the
# file store's two keys set; see .env.example.
set -euo pipefail

APP_PORT="${APP_PORT:-8004}"
DEST="${DEST:-/srv/apps/analogracingclub}"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Deploy dir: $DEST"
if [ ! -d "$DEST" ]; then
	sudo mkdir -p "$DEST"
	sudo chown "$USER:$USER" "$DEST"
fi

echo "==> Sync repo -> $DEST"
# Compose builds from this context; skip git/deps. `.env` is handled below.
rsync -a --delete \
	--exclude '.git' \
	--exclude 'node_modules' \
	--exclude '.env' \
	--exclude '.svelte-kit' \
	--exclude 'build' \
	--exclude 'docker-compose.override.yml' \
	--exclude 'data/accounts.sqlite*' \
	--exclude 'public/assets/rounds/' \
	"$SRC"/ "$DEST"/

# The repo checkout's .env (gitignored) is the source of truth when it exists:
# sync it so edits made there reach the running stack. Without one, whatever
# is already in DEST is kept.
if [ -f "$SRC/.env" ]; then
	if ! cmp -s "$SRC/.env" "$DEST/.env" 2>/dev/null; then
		echo "==> Sync .env -> $DEST/.env"
		cp "$SRC/.env" "$DEST/.env"
	fi
elif [ ! -f "$DEST/.env" ]; then
	echo "error: no $DEST/.env. Copy .env.example there and set BETTER_AUTH_SECRET" >&2
	exit 1
fi
if grep -Eq '^BETTER_AUTH_SECRET=.+' "$DEST/.env"; then
	echo "==> Sign-in: accounts (Better Auth)"
else
	echo "error: BETTER_AUTH_SECRET is not set in $DEST/.env. The app refuses to start in production without it" >&2
	exit 1
fi
for key in STORE_ACCESS_KEY STORE_SECRET_KEY; do
	if ! grep -Eq "^${key}=.+" "$DEST/.env"; then
		echo "error: $key is not set in $DEST/.env. The file store and the app both need it (see .env.example)" >&2
		exit 1
	fi
done

echo "==> Build + start (app + fluree + store) on port $APP_PORT"
# The Compose project name is the directory basename ("analogracingclub"), so a
# stack previously started from the repo checkout is the same project: this
# recreates its containers from DEST and keeps the named volumes.
cd "$DEST"
APP_PORT="$APP_PORT" docker compose up -d --build

echo "==> Status"
docker compose ps

echo
echo "Local smoke test:  curl -s localhost:${APP_PORT}/api/series"
echo "Next: ./scripts/add-route.sh   (routes analogracingclub.com through the tunnel + Caddy)"

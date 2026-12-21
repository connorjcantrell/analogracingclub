#!/usr/bin/env bash
# Export the old site's state for the port to the graph (see import.js and port.sh).
#
#   scripts/port/export.sh [OUT]            OUT defaults to ./port-export (gitignored)
#
# Reads the live MongoDB container (MONGO_CONTAINER, default analogracingclub-mongo-1)
# and the live app (LIVE_URL, default http://localhost:8004) and writes:
#   OUT/manifest.json      seasons, series (championships) and subsessions (events), as Mongo holds them, less the raw files
#   OUT/events/<id>.json   each event's original iRacing file, exactly as the old site stored it
#   OUT/photos/            every file of the old site's round-images volume (PHOTOS_VOLUME, default analogracingclub_round-images)
#   OUT/live/              the live site's /api/series, /api/standings and /api/results answers, for compare.js
# Everything is read; nothing on the old site is changed.
set -euo pipefail

OUT="$(realpath -m "${1:-./port-export}")"
MONGO_CONTAINER="${MONGO_CONTAINER:-analogracingclub-mongo-1}"
MONGO_DB="${MONGO_DB:-arc}"
PHOTOS_VOLUME="${PHOTOS_VOLUME:-analogracingclub_round-images}"
LIVE_URL="${LIVE_URL:-http://localhost:8004}"

mongo() { docker exec -i "$MONGO_CONTAINER" mongosh --quiet "$MONGO_DB" --eval "$1"; }

mkdir -p "$OUT/events" "$OUT/photos" "$OUT/live"

echo "==> Manifest -> $OUT/manifest.json"
mongo '
const strip = (d) => { const { _id, raw, ...rest } = d; return { _id: String(_id), ...rest }; };
print(JSON.stringify({
  exportedAt: new Date().toISOString(),
  seasons: db.seasons.find({}).toArray().map(strip),
  series: db.series.find({}).toArray().map(strip),
  subsessions: db.subsessions.find({}, { raw: 0 }).sort({ startTime: 1 }).toArray().map(strip),
}));' > "$OUT/manifest.json"
python3 -c "import json,sys; m=json.load(open(sys.argv[1])); print('   %d seasons, %d series, %d events' % (len(m['seasons']), len(m['series']), len(m['subsessions'])))" "$OUT/manifest.json"

echo "==> Event files -> $OUT/events/"
for id in $(mongo 'db.subsessions.find({}, {subsessionId: 1}).forEach((d) => print(d.subsessionId))'); do
	mongo "print(JSON.stringify(db.subsessions.findOne({ subsessionId: $id }).raw))" > "$OUT/events/$id.json"
	got=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['subsession_id'])" "$OUT/events/$id.json")
	[ "$got" = "$id" ] || { echo "error: $OUT/events/$id.json holds subsession $got" >&2; exit 1; }
	echo "   $id ($(stat -c %s "$OUT/events/$id.json") bytes)"
done

echo "==> Photos -> $OUT/photos/"
docker run --rm -v "$PHOTOS_VOLUME:/src:ro" -v "$OUT/photos:/dst" alpine sh -c 'cp -a /src/. /dst/ && find /dst -type f | wc -l' | sed 's/^/   files: /'

echo "==> Live answers -> $OUT/live/"
curl -fsS "$LIVE_URL/api/series" > "$OUT/live/series.json"
curl -fsS "$LIVE_URL/api/special-events" > "$OUT/live/special-events.json"
for slug in $(python3 -c "import json,sys; print(' '.join(s['slug'] for s in json.load(open(sys.argv[1]))))" "$OUT/live/series.json"); do
	curl -fsS "$LIVE_URL/api/standings?series=$slug" > "$OUT/live/standings-$slug.json"
	curl -fsS "$LIVE_URL/api/results?series=$slug" > "$OUT/live/results-$slug.json"
	echo "   $slug"
done

echo "Exported to $OUT"

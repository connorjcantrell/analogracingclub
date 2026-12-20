# Analog Racing Club

Website for the Analog Racing Club iRacing league — `analogracingclub.com`. Successor to the
[league](https://github.com/connorjcantrell/league) site. SvelteKit (Svelte 5, adapter-node) +
MongoDB; an admin area where iRacing result files are uploaded and scored; standings computed
per series.

## Quick start (local)

```sh
docker run -d --name arc-mongo -p 27017:27017 -v arc-mongo-data:/data/db mongo:7
npm install
npm run dev                     # http://localhost:5173 — /admin is open from localhost (no password set)
```

`npm run dev` is Vite's dev server with server-side rendering and hot reload; it talks to the
Mongo on `localhost:27017` (`MONGO_URL` to change). To run the production build locally:

```sh
npm run build && ORIGIN=http://localhost:8004 PORT=8004 npm start
```

Or the whole stack in containers (set admin auth in `.env` first — see `.env.example`):

```sh
cp .env.example .env            # fill in the CF_ACCESS_* pair or ADMIN_PASSWORD (+ SESSION_SECRET)
docker compose up -d --build    # app on :8004 + mongo
```

Then open `/admin`, create a series, and upload a result (see [Admin auth](#admin-auth) for
how the area is protected in production). A sample iRacing file lives in
`data/eventresult-86498933.json`; from the CLI:

```sh
npm run ingest data/eventresult-86498933.json -- --series <slug> --round 1
```

## Layout

```
src/routes/            SvelteKit pages (+page.svelte / +page.server.js) and JSON endpoints (+server.js)
  /  standings  results  videos  drivers  about  admin  admin/login  admin/logout
  api/...              the public JSON API;  api/admin/...  the admin API (gated)
  assets/rounds/...    streams admin-uploaded race photos from disk
src/lib/               shared Svelte components + browser-safe helpers (format.js, api.js)
src/lib/server/        server-only domain code: db, import (ingest), scoring, standings, power,
                       event-types, images, videos (YouTube), admin/{auth,access,ops}, views (read models)
src/hooks.server.js    legacy .html redirects, DB handle per request, the admin gate
src/app.css            the site stylesheet (global);  static/assets/  brand images
test/                  node --test suites for the domain modules
```

Pages load their data in `+page.server.js` (rendered on the server, then hydrated); the admin
page mutates through `/api/admin/*` and re-runs its load.

## Series, events, and points

Everything scored is a **series** with a **type**:

| Type | Use |
|---|---|
| `event` | a one-off single session (defaults to 1 round) |
| `season` | a seasonal series |
| `championship` | the annual championship |

Any number can be **active** at once (status `upcoming` → `active` → `complete`). Each series
carries its **own points format** — a copy of a named preset, or a custom JSON scale edited in
admin — so a season and the championship can score differently. Changing a series' format
rescores its stored results from the original JSON.

An event that counts toward two series (a season round that is also a championship round) is
simply uploaded to both; each series scores it under its own format.

### ARC standard format (the default preset)

| Session | Points |
|---|---|
| Qualifying | P1–P4: **7, 5, 3, 1**, only when the next race starts from an inverted grid |
| Sprint | No finishing points |
| Feature | P1–P16: **20, 18, 16, 14, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1** |
| Sprint or feature | **1 point for leading a lap** |

The lap-led bonus is worth **1 point per round**: a driver who leads in both the sprint and
the feature still scores a single point, not two.

Qualifying points are compensation for the invert. The builder compares the qualifying order
with the grid of the race that follows; if that race started in qualifying order (or there was
no race), nobody lost a grid spot, so qualifying pays nothing. The qualifying session is stored
with `inverted: true|false`, and the Fast Four card and badge show only when it was.

AI cars are stripped before scoring and positions re-ranked among humans. So are **entrants
who completed no laps**: iRacing lists every registered driver in every session and gives each
a finish position, even one who never left the pits, so a no-show would otherwise be scored as
a finisher. The check is per session — a driver who sits out qualifying but races still counts
in the race. Presets live in
`src/scoring/formats.js`; add one there to offer it in the admin "New series" form.

> Changing a preset only affects **new** series — each series stores its own copy of the
> config at creation. To apply it to an existing series, open it in the admin page and
> re-pick the format (saving rescores every stored result in that series).

### Power rankings

`/drivers` ranks every driver across **all seasons**, not just the current one. Each
metric is averaged over a driver's events, then **the field is ranked on it and spread evenly
from 100 (best) to 0 (worst)**. Because every category lands on the same scale whatever its
units — placings, lap positions, cars passed — the weights mean what they say, and no single
runaway value can dominate.

| Weight | Metric | |
|---|---|---|
| 35% | Average finishing place per event | lower is better |
| 15% | Average cars passed (start − finish) | higher is better |
| 15% | Average **best**-lap placing per session | lower is better |
| 15% | Average **mean**-lap placing per session | lower is better |
| 15% | Share of the race's led laps | higher is better |

**Overall** is the result of the weekend as a whole, and what that means depends on the
event: a scored series round is decided on **total points**, while a single session awards
none, so the **feature finish** is the result (falling back to the sprint if there was no
feature). `overallOrder()` detects which applies from whether any points were awarded, so it
handles a scored series whose format happens to pay nothing.

**Lap-time placings** are computed twice per session — once on each driver's *best* lap and
once on their *mean* lap (iRacing's `average_lap`, stored as `averageLapTime`) — then averaged
across qualifying, sprint and feature. Best lap captures outright speed; mean lap captures
pace over a full run, so a driver with one hot lap and a scruffy race does not out-rate a
consistently quick one.

**Cars passed** is `start − finish` over every official session, so qualifying counts wherever
a grid slot was recorded.

The published rating is then mapped onto **45–100** (`RATING_FLOOR`) rather than 0–100. The
scale is rank-based, so someone is always last and would otherwise post a bare 0; the floor
keeps the bottom of the table readable without changing anyone's order. The underlying
component scores stay on the raw 0–100 scale in the API.

Ranking deliberately discards margin — a narrow win scores the same as a runaway one — so the
table also reports **Gap**: how far each driver's average finish sits behind the leader's.

**Only the league's last five races count** (`WINDOW`), and every race inside the window counts
the same — there is no recency weighting. A driver's numbers are plain averages over the races
they entered among those five, so sitting one out neither helps nor hurts until it pushes their
results off the back of the window, and a driver drops off the table once none of the last five
are theirs. Every stat the ranking reports (races, wins, podiums, averages) covers that window.

The site itself does not expose the weights: `/drivers` shows only the rating, with a
plain-language "How it works" note. The full breakdown stays in `GET /api/power`.

Drivers below `minEvents` (default 2, `MIN_EVENTS`) within the window are flagged
**provisional** and sorted last, so a newcomer with one win does not top the table. Two races
earn a ranking; a driver keeps it only while at least two of the last five are theirs, so a
regular who stops racing is unranked on their fourth consecutive miss. Tunables live in
`src/power/index.js`; `GET /api/power` accepts `?series=` and `?minEvents=`.

### Uploading a result

The **Upload results** panel takes one iRacing event-result JSON, then asks what it was:

- **Round of a series** — pick the series and round number. An event counting toward two
  series (a season round that is also a championship round) is uploaded to each, and scored
  under each one's format.
- **One-off single session** — just type a name. The event is created on the fly as unscored
  with a single round; no series setup needed. It then appears on the results page like any
  other race, photos and all, and on the home page while it is the latest race.

Re-uploading the same session to the same series replaces it rather than duplicating.

### What each page shows

The site never assumes an event ran qualifying, a sprint and a feature. Both the home page
and the results page read the sessions actually present in the uploaded result, so a single
event that is only a feature gets one tab and one winner, not three with two empty. Columns
with nothing in them (points on an unscored event, grid slots that were never recorded) drop
out too.

**Fast Four** is the exception, because it is a *points-format* feature rather than a session
one: it names the qualifying places the series actually pays. `publicSeries` exposes
`qualifyingPlaces` from the format's `qualifying.base`, so the ARC standard (7-5-3-1) shows a
Fast Four card, and a format scoring no qualifying places shows none.

### Race photos

Each stored result has a **Photos** panel in the admin results list: upload one or more
images (JPEG/PNG/GIF/WebP) and they appear as a gallery on the race's results page, with a
click-to-enlarge lightbox. Oversized files are downscaled in the browser
before upload, so phone and camera shots go up as-is.

Mark one photo per round as **★ Featured** and it becomes the site's link-preview image while
that round is the newest (see *Link previews*). Removing the featured photo clears the flag;
with none set, the preview falls back to the logo.
Files are stored under `public/assets/rounds/<subsession>/`, named by content hash (so
re-uploading the same file is a no-op) and kept in the `round-images` volume.

### Race videos (YouTube)

The **YouTube channels** panel in the admin follows the channels that stream or upload the
league's races: paste a channel URL, an `@handle` or a channel id and it is resolved to its
`UC…` id. The server reads each channel's public Atom feed (its latest ~15 uploads; no API
key, no quota) every `VIDEO_POLL_MINUTES` (default 30, `0` turns the poll off) and on the
panel's **Check now**. Any upload with `analogracingclub.com` in its **description** is stored
in `videos`; everything else is ignored — the title doesn't count, so creators opt a video
in by linking the site.

A video is not pinned to a race when stored. It belongs to whichever stored event was the
latest to start before it was published (with a three-hour lead so a stream that goes live
ahead of the green flag counts for that race), worked out on every read — so a result
uploaded the morning after still claims the night's videos. Matched videos appear as
click-to-play thumbnails under **Videos** on the race's results page, and all together,
newest first, at `/videos`. The
admin's video list shows which race each one lands on; **Hide** keeps a false positive off
the site, and removing a channel removes its videos.

### Deleting a series

The **Delete** button in the *Edit series* panel removes the series **and every result filed
under it**, including uploaded photos, then drops drivers no longer referenced by any result.
It asks you to type the series slug before doing anything. The API mirrors that:
`DELETE /api/admin/series/:slug` without `?confirm=<slug>` is a dry run that answers 409 with the
result count; with it, the cascade runs and the response reports how many results and photos
went. Deleting a single result (`DELETE /api/admin/subsessions/:id`) also removes its photos.

### Home page

The home page runs in order of what a visitor comes for, one block leading and the rest
beneath it, each behind a hairline:

1. **The next race**, as the page's one big block. When a bot is configured to read the club's
   Discord server (below) and an event is scheduled, it is that event: name, start time (the
   league's zone from the server, the viewer's own once the page is in a browser, with "in 3
   days" while it is under a week off), place, its cover picture beside,
   and a **How to apply** button leading to the About page's section on joining; the event's
   name and cover link to it on Discord, where its description stays. An event under way shows as **Happening now**; a scheduled one
   nobody started falls off three hours after its start. With no event the block is the season
   as it stands (the championship, how many rounds have run and the last one's track) with the
   same button, over the newest race photo. The server reads the events every
   ten minutes with a bot that is a member of the server (`DISCORD_BOT_TOKEN`, no permissions
   needed, plus the server's `DISCORD_GUILD_ID`) into the `discordEvents` collection, so a page
   load never waits on Discord. A recurring event appears once, at its next occurrence, as
   Discord reports it.
2. **The last race beside the championship.** On the left, the last uploaded race's top eight as
   the results list orders them (by points; an unscored single session by the deciding race's
   finish), under its title and the line beneath as the results page shows them, linking to
   its full results. On the right, the championship's top eight after the rounds run so far
   ("After Round 3 of 8 at Watkins Glen", the track linking to that round's results, the title
   and a link to the full standings). In both, a driver cleaner than the median sits on green, as the
   results and standings pages paint them: the race against its own field, the championship
   over its rounds. The championship shown is the current
   season's once it has run a round; until then it is the season before's, so the page never
   shows an empty table while a new season waits for its first race.
3. **From the track**: one sideways-scrolling strip of the newest race photos (each round's
   featured one, linking to the race) and videos (playing in place), newest on the left.
4. **Club incidents per corner**, at the foot: the figure after the latest race, its move since
   the race before, and the chart of the figure after each of the club's last races.

Stake has no place on the home page; it lives at `/stake`.

### Link previews

Every page carries Open Graph / Twitter tags. The image is the newest result's featured photo
(else the logo), rendered on demand to 1200×630 by `sharp` at `/og/<name>.jpg` and cached under
the photo store; the name encodes the source file, so it changes when the featured photo does.

## Admin auth

`/admin` and `/api/admin/*` are gated by `requireAdmin` (`src/admin/auth.js`), which picks a
mode from the environment:

1. **Cloudflare Access** (production — same scheme as league): set `CF_ACCESS_TEAM_DOMAIN` and
   `CF_ACCESS_AUD`. Access challenges the visitor at the edge (GitHub via the Zero Trust identity
   provider) and forwards a signed JWT; the origin verifies it against the team JWKS (signature,
   audience, issuer, expiry — fail-closed, `src/admin/access.js`). The password form is bypassed
   and "Log out" goes to Cloudflare's `/cdn-cgi/access/logout`.
2. **Password form**: `ADMIN_PASSWORD` set, Access unset. A signed, expiring cookie
   (`SESSION_SECRET`) keeps you logged in; 10 failed attempts lock an IP for 15 minutes.
3. **Dev mode**: nothing set — admin works only from loopback.

### Cloudflare Access setup

1. Zero Trust dashboard → **Access → Applications → Add an application → Self-hosted**.
   Domain `analogracingclub.com`, and add the paths `/admin` and `/api/admin`
   (each as its own public hostname entry, path prefix). The identity provider (GitHub) and
   team domain already exist from the league app; reuse them.
2. **Policy**: Allow, include your GitHub login / email (copy league's policy).
3. Copy the application's **Audience (AUD) tag** into `.env` alongside the team domain
   (`connorcantrell.cloudflareaccess.com`), then `docker compose up -d`.
4. Verify: `/admin` in a fresh browser triggers the GitHub login; `curl https://analogracingclub.com/api/admin/series`
   with no token gets a Cloudflare login redirect at the edge, and hitting the origin directly
   (`curl -H 'Host: analogracingclub.com' localhost/api/admin/series`) is refused with 403.

## Car vote (`/vote`)

A hidden page (no nav link, `noindex`) where drivers pick next season's car by spending the
championship points they earned this season. Everything lives under `src/lib/server/vote/` and
`src/routes/vote/`; admin controls are at `/admin/vote` (behind the usual admin gate).

**Voter flow:** each driver gets a random passcode (`XXXX-XXXX`), generated on `/admin/vote` —
the Copy button puts a DM-ready line on the clipboard. Entering it on `/vote` signs the driver
in (signed cookie, same `SESSION_SECRET` as admin; the code is also kept in localStorage so a
returning browser signs back in by itself). The driver's budget is their final points total in
the series the vote was created from, scaled down by a tenth and rounded up (43 → 5, 50 → 5);
they spend it on the bars themselves (+/−/Clear/Max per car) and can re-save until the window
closes. Sign-in attempts share the admin form's per-IP throttle, and Regenerate kills a leaked
code instantly.

**Live tally:** the page holds a Server-Sent Events stream (`/vote/stream`) that re-reads the
ballots every 3 s and pushes changes into the bar graph (bars are proportional to the leader;
rows re-sort live); a heartbeat keeps Cloudflare/Caddy from cutting the idle connection. When
the window ends the page flips to the winner banner on its own.

**Running one:** on `/admin/vote` — title, source series, the eligible cars (checked from a
fixed catalog in `src/lib/server/vote/index.js`), optional start (blank = now), duration in days
(default 3). "End vote now" closes it early; delete removes the ballots too. No external setup:
passcodes replace OAuth, so nothing else to configure.

## Deploy (behind the connorcantrell.com foundation)

Runs as a Docker Compose stack on the Orange Pi; Cloudflare Tunnel → Caddy → `localhost:8004`.
`analogracingclub.com` is its own Cloudflare zone, so it needs its own tunnel ingress and DNS.

```sh
./scripts/deploy.sh      # rsync -> /srv/apps/analogracingclub, docker compose up -d --build
./scripts/add-route.sh   # tunnel ingress + Caddy block + DNS instructions for analogracingclub.com
```

The image is built in two stages (`npm run build` → `node build`). Compose passes `ORIGIN`
(default `https://analogracingclub.com`), which SvelteKit checks on form posts such as the admin
login; `BODY_SIZE_LIMIT` is raised in the Dockerfile for result and photo uploads. Uploaded photos
live in the `round-images` volume at `/app/public/assets/rounds` (`IMAGES_DIR` to override).

`deploy.sh` refuses to run unless the deploy dir's `.env` configures admin auth (the
`CF_ACCESS_*` pair, or `ADMIN_PASSWORD`).
`add-route.sh` adds `analogracingclub.com` + `www` to the tunnel ingress (repo template and
`/etc/cloudflared/config.yml`), a Caddy site block (www → apex redirect), reloads both, then
creates the zone's CNAMEs via `cloudflared tunnel route dns` or prints the two records to add
in the dashboard (`@` and `www` → `<TUNNEL_UUID>.cfargotunnel.com`, proxied).

**Rollback:** remove the Caddy block + ingress rules and reload; `docker compose down` (the
`mongo-data` and `round-images` volumes are retained).

**Backup:** state lives in two volumes — `mongo-data` (results, series, drivers) and
`round-images` (admin-uploaded race photos). Back up both.
```sh
# Database
docker compose exec mongo mongodump --db arc --archive | gzip > arc-$(date +%F).gz
# Uploaded photos
docker run --rm -v analogracingclub_round-images:/src -v "$PWD":/out alpine \
  tar czf /out/arc-photos-$(date +%F).tgz -C /src .
```

> `docker compose down -v` destroys both volumes, photos included. Use plain
> `docker compose down` unless you intend to wipe all state.

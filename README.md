# Analog Racing Club

The club's site, `analogracingclub.com`. This is the `kg` branch: the rewrite of the site on an
RDF graph. SvelteKit (Svelte 5, adapter-node) serves the pages, [Fluree](https://flur.ee) holds
every fact as RDF, and [VersityGW](https://github.com/versity/versitygw) keeps the original files
behind the S3 API. Accounts live in a SQLite file. There is no MongoDB.

Drivers have accounts of their own, made by invitation. A signed-in driver has a profile (their
ranks, stake and record) and places their stake points in polls: car polls, track polls and
schedule polls. See "Accounts" and "Polls" below.

The words used here (event, championship round, single session, heat, feature, points format,
stake) are defined in the concept graph, which is kept in Rune. It is stored in Fluree with the
facts, and the pages take their tooltips and term summaries from it, so a definition is written
once (see "The concept graph on the pages" below). The classes and properties the app writes are
in `vocab/ontology.ttl`, each one linked to the concept that defines it.

## Quick start (local)

Everything runs with Docker Compose: the app, Fluree and the file store.

```sh
cp .env.example .env            # set BETTER_AUTH_SECRET, STORE_ACCESS_KEY and STORE_SECRET_KEY
docker compose up -d --build    # app on http://localhost:8004, with fluree and store behind it
docker compose exec app npm run account -- create you@example.com --admin
```

Then sign in at `/login`, open `/admin`, create a season and a championship, and upload an event
file. The test set lives in `data/`: the six rounds of the Fall 2026 championship and the Long
Beach single session.

To look around without Docker, Fluree, the file store or a `.env`, run the demo:

```sh
npm install
npm run demo                    # http://localhost:5173, on data held in memory
```

It starts with the Fall 2026 championship and the Long Beach single session uploaded from `data/`,
an empty Winter Series, one open car poll, and two placeholder accounts: an admin linked to a
driver, and a plain driver account. The sign-in page lists both while the demo runs, and the
terminal prints them at the first request. Everything is held in memory and comes back as it was
at the next start; nothing is read from or written to Fluree, the store or `data/accounts.sqlite`.
The demo is the dev server only: the built site refuses to start with `ARC_DEMO=1`, so the
placeholder accounts cannot exist on the deployed site (see `src/lib/server/demo`).

To test against the real stack with values of its own, keep them in `.env.test` (gitignored; the
block to copy is at the end of `.env.example`): its own three secrets, its own ledger and accounts
file, and two test accounts the dev server makes at start, an admin and a driver account. With
`TEST_SEED=1` it also uploads the test set from `data/` into the graph when the graph is empty.

```sh
docker compose --env-file .env.test -f docker-compose.yml -f docker-compose.dev.yml up -d fluree store
npm run dev:test                # the dev server, reading .env.test instead of .env
```

For development with hot reload, run Fluree and the store in Docker and the app outside it:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d fluree store
npm install
npm run dev                     # http://localhost:5173; /admin is open from this machine under the dev server
```

`docker-compose.dev.yml` publishes Fluree on `localhost:8090` and the store on `localhost:7070`.
Outside production the app reads the store's keys from `.env`, so they are written down once.

From the command line, through the same steps as the admin page:

```sh
npm run ingest -- data/eventresult-88714493.json --championship fall-2026 --round 1
npm run ingest -- data/eventresult-90244665.json --single --format incremental/v1
```

## What happens to an event file

1. **Receive.** The admin uploads an iRacing event file and says what the event is: a round of
   a championship, a single session or a special event, and whether it counts toward stake.
2. **Keep.** The file goes to the file store unchanged, under the SHA-256 of its bytes
   (`events/<sha256>.json`), and the graph records where it is.
3. **Lift.** An RML mapping (`src/lib/server/lift/event.rml.ttl`, run by RocketRML) turns the
   file into RDF exactly as iRacing reported it. That is the event's raw graph.
4. **Classify.** The club graph records what the event is.
5. **Process.** The club's rules are applied to the raw graph: no-shows are removed and the
   rest ranked again, each session is named a qualifying, heat or feature session, and the
   event's points format pays. That is the event's processed graph. The raw graph is not changed.

Uploading the same event again changes nothing. Standings and stake are stored nowhere: they are
worked out from the processed graphs whenever a page asks.

Named graphs, all in one ledger:

| Graph | Holds |
|---|---|
| `graph/event/<id>/raw` | One event as iRacing reported it |
| `graph/event/<id>/processed` | Classification, session kinds, points, the event's season |
| `graph/club` | Seasons, championships and their schedules, what each event is |
| `graph/points-formats` | The points formats, loaded from `src/lib/server/points/formats.js` at start |
| `graph/concepts` | The concept graph, loaded from Rune (`CONCEPTS_URL`) at start |
| `graph/drivers` | The driver registry |
| `graph/files` | One record per stored file |
| `graph/cars` | The car series a car poll is voted on, loaded from `catalog/cars.ttl` at start. Every car on iRacing's car page is in exactly one: cars that race together are grouped by hand in `catalog/club-series.json`, where each user manual is also matched to its car, and any other car is a series by itself. The picker lists the analog ones unless the admin widens it |
| `graph/tracks` | Every track with its layouts, loaded from `catalog/tracks.ttl` at start |
| `graph/car-names` | The admin's own names for car series, kept apart from the generated catalog |
| `graph/photos` | Each event's event photos (their public URLs) and which one is featured |
| `graph/polls` | Every poll's definition and its options |
| `graph/poll/<slug>` | For one poll: the stake points each driver holds in it, and the ballots saved |

Every graph the app writes also says which graph it is (one triple naming itself as a named
graph), and every read checks for it. Fluree 5.0.2 was seen to answer a read of one named graph
with another graph's contents for a moment after its background indexer publishes. A read that
comes back as the wrong graph is asked again, and fails loudly if it stays wrong, so a wrong
answer is never shown, cached or written back (`src/lib/server/graph/index.js`).

## Rules worth knowing

- **Events without a heat.** An event's one race is its feature, and the pages list a heat only
  for an event that ran one.
- **Qualifying points need an invert.** The Fast Four bank points for the grid places the invert
  takes from them, so qualifying pays only when the race after it started from an inverted grid:
  the drivers who ran both sessions do not start in qualifying order. The processed graph records
  which on the qualifying session (`arc:gridInverted`). Round 5 of Fall 2026 (Road America, no
  heat) started in qualifying order, so uploaded now it pays no qualifying points. The live site
  stored that round before the rule, which is the one place its standings differ from an upload
  made today.
- **Stake** follows `src/lib/stake-rules.js`: the clean-driving multiplier is taken from a
  driver's incidents per corner over the season's own races among the club's last 8, every corner
  counting in full. A driver who has raced fewer than 2 of the season's events (a round, a single session or a
  special event alike; last season's do not count) holds their stake provisionally:
  it is calculated and shown, at a multiplier of 1, and a provisional driver is given no stake
  points when a poll takes them.
- **The limit on incidents per corner** is in `src/lib/stake-rules.js` too: at or over `IPC_LIMIT`
  (0.050) in the championship standings a driver is over the club's limit, with `IPC_GRACE_RACES`
  (2) races to bring it under before they sit out the rest of the season; from `IPC_WATCH` (0.040)
  up to it is the warning band. Wherever a rate is shown (every result, the standings, the home
  page, Stake) the row goes yellow in the band and red at the limit, the rate coloured with it,
  and the "Inc/corner" header explains the three colours on hover or tap; the green is the cleaner
  half of the field. A driver over the limit is never also painted green.
- **Championship status** is never set by hand. A championship is complete when every round on
  its schedule has an uploaded event.
- **What the admin decides is allowed.** An event can be uploaded as a round that is not on the
  schedule, or as a round that already has an event, and a schedule can be changed at any time.
  The upload says what was unusual and records it as asked. A round off the schedule counts in
  the standings and toward stake, but not toward the championship's status.
- **Points formats** are versioned: Fast Four v0 (Summer 2026's table, with no lap-led bonus),
  Fast Four v1, Fast Four v2, Incremental v1 and Unscored (a session kept on the record that pays
  nothing) today. A championship names one for all its rounds; a single session or special event
  is assigned one at upload. A rule change is a new version, never an edit.
- **Seasons** are windows of time. An event belongs to the season its start time falls in, and
  its points count toward that season's stake unless it was left out at upload.
- **Dropped rounds and double points** belong to the championship and its schedule, and are
  applied when standings and stake are worked out.

## Polls

A poll is a named decision put to the drivers: each places their stake points on its options
while it is open, and one or more options win. The admin makes and runs polls at `/admin/polls`,
and drivers vote on the poll's own page, `/polls/<slug>`, which can be shared. A poll that is
running is shown at the top of the home page, and `/polls` lists the polls running and those closed in the last 30 days. The arithmetic is in `src/lib/server/poll/tally.js` and the rest in
`src/lib/server/poll/index.js`.

- **Stake points.** When a poll is created, 100 points (or the total the admin sets) are shared
  among the drivers who hold stake in the chosen season, in proportion to it, as whole numbers
  that add up exactly. They are fixed then; "Take stake points again" takes them afresh until the
  poll closes.
- **Ballots.** A driver splits their points across the options in whole numbers, need not place
  them all, and can change the ballot until the poll closes. Only an account linked to a driver
  who holds stake points can save one.
- **Window.** A poll opens and closes at set times on the club's clock (Pacific). The admin can
  move either, or close it at once.
- **Winners.** The options with the most points win, up to the winner count. Level on points, the
  option more drivers backed ranks higher, then the one listed first. An option with no points
  never wins.
- **What shows when.** Everyone sees a poll's options, how many ballots are in and, from the
  moment it opens, the tally as it stands: which options lead, live. The result (the winners)
  is named once the poll has closed. Each driver's ballot is the admin's alone throughout.
- **Placing points.** On the poll's page a driver places stake points with + and - on each
  option (press and hold to keep going), takes them all back with Clear, and finds an option
  with the search. Nothing is typed and there is no save button: each change is saved a moment
  after it is made, and can be changed until the poll closes. The options are listed in the
  order they stand, with a line under the last one that would win, and the page asks for the
  tally again every few seconds while the poll is open, so other drivers' points arrive by
  themselves. An option is shown with its picture where the catalogs have one for its name.
- **Shortlist.** A poll can take its options from the winners of another poll.
- **A championship's schedule.** The opening and final rounds are usually voted on in two schedule
  polls held together, and the rounds between in one poll. A poll for one round decides that
  round. A poll for several rounds elects that many tracks and not their order: the admin says
  which round each takes when putting them on the schedule. A track is on a championship's
  schedule once, in one layout (the no-repeat rule): where two polls held together would both
  place it, the round where it holds more stake points keeps it and the other takes its next
  track; and a track a poll has elected is removed from the options of the championship's polls
  that close after it, with any points on it back with their drivers. Which track an option is
  comes from the track catalog; a typed option is read as `Track - Layout`.
- **The round pages.** The opening and final rounds have a page layout of their own
  (`OpeningFinalPolls`), and so has the poll for the rounds between (`MiddleRoundsPoll`): each
  shows the championship's rounds in a row with the ones being decided lit. A poll can carry a
  short note from the admin, shown under it.
- **Picking options.** The admin picks a car poll's options from the car series in the catalog
  (analog series by default) and a track poll's from the track layouts, instead of typing them;
  typing still works. The catalogs are the files in `catalog/`, generated by
  `scripts/catalog/collect.py`, loaded into Fluree when the app starts, and the image carries
  them (`COPY catalog` in the Dockerfile). A series can be given the club's own name on the form.
- **Follow-on polls.** A poll can be followed on, once it has closed, by another whose options are
  its winners and whose winner count is its own: a car poll closes with four series winning, and a
  follow-on poll between those four with one winner leaves one. The admin makes it from the closed
  poll's **Follow on** button. It starts from zero, with every driver holding their full stake points
  again, and selects fewer than the poll it follows had.
- **Schedule polls** are linked to one or more rounds of a championship's schedule. The
  championship is made first, with its round count; the admin then makes the poll and gives the
  rounds it is linked to ("1", "1, 7" or "2-6"). Linked to one round, its top track wins it;
  linked to several, its top tracks (as many as rounds) win, and not their order. Each poll has
  its own stake points, so a driver spends their full share in every poll they vote in. A
  championship is usually decided with two polls held together, for the first and the last
  round, and then a third for the rounds between, made once they have closed. "Put winners on
  the schedule" writes the winning tracks to the championship's schedule and lengthens it to
  the round count if it is shorter.
- **No-repeat rule.** A track fills at most one round of a championship. Polls that close at the
  same moment are decided together: the round where the track holds more points keeps it, and
  the other takes its next track. A poll that closes later passes over tracks already placed.
  "Close now" on one of a pair closes both at the same moment, so they stay together.

## The concept graph on the pages

The concept graph is kept in Rune, and Rune is where it is changed. Every time the app starts it
asks Rune for the whole graph (`CONCEPTS_URL`, by default
`http://127.0.0.1:7863/g/analog-racing-club/export.ttl`) and puts it in the named graph
`graph/concepts` (an unchanged graph commits nothing). To change what a tooltip says, change the
concept's definition in Rune and restart the app. When Rune cannot be reached at start, the app
says so in its log and the pages keep the concepts loaded the last time it was.

- `src/lib/concepts.js` lists the concepts the pages show, and which label each one explains.
- `ConceptTip.svelte` is the "i" button with a concept's definition and example, as on the Stake
  page title. Table headers and form labels carry the definition as their hover text.
- `/api/concepts` returns every concept as stored in Fluree, and `/api/concepts/<slug>` one.

A label with no concept keeps its own hand-written text.

Rune marks a concept an agent added or changed with a `skos:editorialNote` until its owner has
reviewed it. `/api/concepts` returns the note as `review` for a concept listed in the collection
`collection-for-review`.

## Layout

```
src/routes/            SvelteKit pages (+page.svelte / +page.server.js) and JSON endpoints (+server.js)
  /  results  standings  stake  polls  about  profile  login  logout  join/<token>
  admin  admin/polls  admin/accounts
  api/...              the public JSON API;  api/admin/...  the admin API (gated)
src/lib/               shared Svelte components and browser-safe helpers (format.js, seasons.js, stake-rules.js)
src/lib/server/
  graph/               the Fluree client, and the names and terms the app writes
  store/               the file store client (S3)
  lift/                the RML mapping and the step that runs it
  process/             classification, session kinds and points for one event (pure)
  points/              the points formats
  club/                seasons, championships, schedules, what each event is, championship status
  concepts/            loading the concept graph into Fluree and reading concepts back
  upload/              the upload steps, and the command-line upload
  read/                the read model the pages share, rebuilt only when the ledger moves
  standings/  stake/   the folds over a championship's rounds and a season's events
  profile/             a driver's ranks, stake and record for a season
  discord/             the summary posted to the club's webhook, and the server's scheduled events
  poll/                polls: stake points, ballots, tally, winners, schedule polls
  account/             sign-in (Better Auth), driver accounts, invitations
src/hooks.server.js    legacy .html redirects, who is signed in, the admin gate, loading the points formats
vocab/                 the concept graph and the ontology draft
data/                  the test set of event files
test/                  node --test suites
```

Pages load their data in `+page.server.js`. The admin page changes things through
`/api/admin/*` and runs its load again.

## Tests

```sh
npm test                 # everything, with the graph and the file store held in memory
npm run test:stack       # the same pipeline against a running Fluree and file store
```

`npm test` needs no server. `test/rebuild.test.js` uploads the test set and checks championship
status at every stage from 0 to 6 rounds, events without a heat, and stake. Its standings check
compares the Fall 2026 table with the one the live site showed on 20 December 2026, column for
column; the only differences are the qualifying points Round 5 paid before the invert rule,
which `test/helpers/club.js` lists driver by driver.
`npm run test:stack` needs `fluree` and `store` running with their ports published (the
development command above) and writes to a ledger of its own.

- `test/polls.test.js` runs the polls end to end: the admin creates each poll through the route
  the admin page calls, with the request the page builds; drivers save ballots through the route
  the polls page calls; and the clock is moved to open and close them. It covers a car poll with
  four winners and the poll between those four, a car poll with its follow-on poll, schedule polls for rounds
  1 and 7 of seven held together, and the middle five rounds in one poll.
- `test/driver-accounts.test.js` covers the driver link, invitations, the join page and the
  profile page, each run on a fresh accounts file in the temp folder.
- `test/profile.test.js` checks the ranks against the stake and standings pages.
- `test/port.test.js` runs the port (`scripts/port/import.js`) over the test set in the old
  database's shapes, against a graph in memory, and checks the standings and the photos.

`npm test` loads `test/helpers/register.js` first, which lets a test import the site's route
modules (`$lib` and the `$app` stand-ins). To run one file: `npm test -- test/polls.test.js`.

## Accounts

Everyone signs in the same way, with an email address and a password, at `/login`. Accounts are
kept by [Better Auth](https://better-auth.com) in one SQLite file (`ACCOUNTS_DB`, default
`data/accounts.sqlite`; the `accounts` volume in the Compose stack), with passwords stored hashed.
Nothing about an account is written to the graph (`src/lib/server/account/`).

- **Privileges.** An account's privileges decide what it can do. `admin` is the only privilege
  for now, and `/admin` and `/api/admin/*` open only to an account that holds it.
- **Driver accounts.** An account can be linked to one driver in the driver registry, and a
  driver has at most one account. Linked, it holds that driver's stake points in polls and shows
  their profile.
- **Profile.** Anyone signed in has a profile icon at the right of the header (on a phone, a
  Profile line in the menu). It opens `/profile`: the driver's performance rank, cleanliness
  rank, stake and record for a season, a sign-out button and, for an admin, the way into the
  admin page. A profile is shown only to its own account.

There is no public sign-up, so that nobody can claim another driver's stake points.

**The admin's account** is made from the command line; the password is typed at a prompt and
never echoed:

```sh
npm run account -- create you@example.com --admin    # in Compose: docker compose exec app npm run account -- ...
npm run account -- password you@example.com          # replace a forgotten password, and sign it out everywhere
npm run account -- list
```

Then link it to your own driver at `/admin/accounts`, under "Accounts with no driver".

**The admin area behind Cloudflare Access.** In production `/admin` and `/api/admin/*` sit behind
Cloudflare Access, which signs the visitor in at the edge with GitHub (and its two-factor
sign-in) and forwards a signed token. With `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` set, the
app verifies that token (`src/lib/server/account/access.js`) and lets the request in only when
the address Access vouches for belongs to an account holding the admin privilege; the account's
own password is not asked for there, and a request that gets round the edge is refused. So the
admin's account must use the same email address GitHub gives Access. With the pair unset, the
admin area is gated by the account's own sign-in alone.

**A forgotten password** is replaced from `/login` → "Forgot your password?": the address gets
an email with a link to `/reset-password/<token>`, which works for one hour and once; the new
password signs the account out everywhere else. The reply is the same whether or not an account
exists for the address, and one address may ask five times in 15 minutes. Email goes through
[Cloudflare Email Sending](https://developers.cloudflare.com/email-service/) from the Pi, with
no mail server (`src/lib/server/mail/`): set `CLOUDFLARE_ACCOUNT_ID`, an API token holding
"Email Sending Write" in `CLOUDFLARE_EMAIL_TOKEN`, and `MAIL_FROM` on a domain onboarded to Email
Sending (see `.env.example`). With any of the three unset, the page says resets are not set up and
the command line above is the way.

**A driver's account** is made by invitation, at `/admin/accounts`: press Invite beside the
driver and send them the link it shows. The link is shown once (only its hash is kept), works
once and lasts 14 days. The driver opens it, chooses their own email address and password, and
is signed in. A new link for the same driver stops the earlier one working. A driver appears in
the list once an event they raced in has been uploaded.

- `BETTER_AUTH_SECRET` signs the session cookie and is required in production
  (`openssl rand -hex 32`). `ORIGIN` is the site's public address.
- Ten failed sign-ins from one address lock it out for 15 minutes. Wrong invitation links count
  the same way.
- Under `npm run dev` the admin area also opens to requests from the same machine with nobody
  signed in, so it can be worked on before any account exists. The built server never does this.
- Node 22.13 or newer is needed: the accounts file is read with Node's built-in SQLite, which
  prints an "experimental feature" warning at start-up on Node 22.
- An accounts file made before driver accounts existed is brought up to date when the app
  starts: it keeps its accounts and gains the driver link and the invitations table.

## The admin page

`/admin` is one season's page: `?season=<slug>` picks it, and without one it is the season today
falls in, else the newest. It shows that season's championships with their rounds, the events
whose start time falls in it, and the upload for them; a new championship made there is that
season's. An event belongs to the season its start time falls in whatever page it was uploaded
from, and the upload's message says so when that is another season. Events no season's window
holds are listed apart, under the season's events. Seasons themselves are made and changed in the
Seasons section, whichever season is showing.

Each event's line opens a photo panel: event photos are uploaded there (JPEG, PNG, GIF or WebP, up
to 8 MB each, larger ones shrunk in the browser first), one can be made the featured picture that
stands for the event on the home page and in link previews, and any can be removed. The files
live in the images directory under the event's id (`/assets/rounds/<event id>/<hash>.<ext>`, the
`round-images` volume) and the graph records their URLs (`graph/photos`, `src/lib/server/photos`).

## Discord

Each uploaded event is posted to the club's Discord in plain text (`src/lib/server/discord`):
first, when the event brought anyone into good company, a post of one line welcoming them, then
the results post. A driver linked to a Discord account on the accounts page is
tagged; the rest are named.

- **Welcome**: its own post, ahead of the results, tagging the drivers who entered good company
  with the event (see the Good Company role below), as the season stood after it, into the
  **Good Company** role. Nothing is posted when nobody did.
- **Results**: the top eight of the event in the round's overall order (points across its
  sessions, then the feature finish), each with those points, under a heading that names the race
  by its round and track ("Results · round 6 of 6 at Knockhill Racing Circuit", or the track alone
  for a single session; never the track's configuration) and links the results page.
- **Standings**: one line, "Standings after round 6", linking the championship's standings page. A
  championship round only; a single session or special event has none.

The posts go as the upload finishes, and the upload's message on the admin page says so, or
why not; a failed post never fails the upload. Each event's line has a **Discord** button that
posts them again from what is stored (`POST /api/admin/events/<id>/discord`); an earlier event reads
as it did at the time, and no role is changed. `DISCORD_WEBHOOK_URL` is the webhook (Server
Settings → Integrations → Webhooks); empty, nothing is posted and the admin page says so.

The home page's **Next race** banner is the server's next scheduled event: its name, start,
place and cover, linking to it on Discord. A bot that is a member of the server reads the events
every ten minutes into the graph (`graph/discord-events`), so a page load never waits on
Discord; an event under way shows as "Happening now", and a scheduled one nobody started falls
off three hours after its start. `DISCORD_BOT_TOKEN` and `DISCORD_GUILD_ID` turn it on (see
`.env.example`); with either empty the banner shows the season as it stands.

The same bot keeps the **Good Company** role in step with the season's incident rates
(`src/lib/server/discord/roles.js`), after every upload, after every reprocess, and from the
admin page's **Sync Good Company** button. The season is the one running now (else the most
recent to have started), and its events are every event whose date falls in it: championship
rounds, single sessions and special events alike. A driver who completed two or more of them (a
lap or more) is rated by their incidents per corner across those with a corner count on file;
the drivers under the median of those rates are in good company. The role is added to the
members who should hold it and taken from everyone else holding it, so the role's list is the
rule's list. The sync posts nothing: the drivers who entered good company with an event are
welcomed in a post of their own ahead of that event's results.

Who a driver is on Discord is a link the admin makes on the accounts page: **Find drivers on
Discord** reads the server's members and proposes one for each unlinked driver by name (the same
name, every word of the shorter name in the longer, or the last name with the first initial; two
members who fit as well get no proposal), and the admin approves it or picks the member. Only an
approved link counts, so the role is never given on a guess; a driver in good company with no
link is named in the sync's message. The links live in `graph/discord-members`. The bot needs
the Manage Roles permission, its own role above "Good Company" in the server's role list, and
the Server Members intent; `DISCORD_GOOD_COMPANY_ROLE_ID` names the role.

**Invitations by direct message.** A driver with an approved link on the accounts page and no
account gets an **Invite on Discord** button (and the page an **Invite N on Discord** button for
all of them, sent one at a time): the same single-use invitation as **Invite**, with the bot
sending its link to that Discord member (`src/lib/server/discord/dm.js`, `invite.js`). It needs
only `DISCORD_BOT_TOKEN`. A member who takes no direct messages from server members cannot be
reached (Discord error 50007): the invitation is made all the same and the page shows its link to
pass on another way.

## Not on the new stack yet

These parts of the old site are not in this branch. Their code is on `main`.

- Race videos and the followed YouTube channels: likewise the home page's video row.
- Schedule posts and the power rankings API.
- Track selection by picking drivers (each round's track chosen by a named driver). Polls,
  schedule polls included, are on the new stack; the picks are not.

Link previews use the logo.

## Moving the old site over

`scripts/port` carries the old site's state (MongoDB on `main`) into the graph. It is a one-off,
run while both stacks are up, and safe to run again: events already in the graph are kept (pass
`IMPORT_ARGS=--redo` to upload them afresh) and seasons already there are left alone. Nothing on
the old site is changed, and its MongoDB keeps running throughout.

```sh
DEST=/srv/apps/analogracingclub-kg APP_PORT=8005 ./scripts/deploy.sh   # the new stack, beside the live one
./scripts/port/port.sh                                                # export, photos, import, compare
```

1. `export.sh` reads the live MongoDB container (`MONGO_CONTAINER`, default
   `analogracingclub-mongo-1`): one `manifest.json` with the seasons, series and events as the old
   site holds them, each event's original iRacing file (`events/<id>.json`), every photo file of
   the old `round-images` volume, and the live site's `/api/series`, `/api/standings` and
   `/api/results` answers. The export lands in `port-export/` (gitignored).
2. The photo files go into the new stack's `round-images` volume, so the old URLs keep working.
3. `import.js` runs inside the new app container (`docker compose run`, so it has the stack's
   environment) and writes the graph: the season, then each series as a championship with its
   schedule, dropped-round count and points format, then each event through the same `uploadEvent`
   the admin page uses, in start order, then each event's photos. A series is a championship; a
   hosted session is a single session; a championship belongs to the season its first event
   starts in. Points formats are matched by what they pay, so Summer 2026's "custom" table is
   found to be Fast Four v0, "field-size" Incremental v1 and "unscored" Unscored.
   `node scripts/port/import.js port-export --memory` runs the same steps against a graph held in
   memory, to check the plan without a stack.
4. `compare.js` reads the new stack's answers (`KG_URL`, default `http://localhost:8005`) against
   the saved live ones and prints every difference: standings row by row, every driver's finish
   and points in every session, each event's photo count and featured photo, and the single
   sessions. The differences to expect are the invert rule's: qualifying points the old site paid
   for a race that started in qualifying order (Round 5 of Fall 2026; Summer 2026 has none), and
   the totals and drops that follow from them; and a championship's status, which the old site
   set by hand and this one works out (Fall 2026 reads "complete" here with all six rounds in).
   The port of 20 December 2026 showed exactly those and nothing else.

The old site's schedule-card images (`schedule-*` folders) are copied with the rest but belong to
nothing here; its schedule posts and track picks are not moved (see above). Its Discord state
needs no move: the events are read from Discord again.

## Deploy (behind the connorcantrell.com foundation)

Runs as a Docker Compose stack on the Orange Pi; Cloudflare Tunnel → Caddy → `localhost:8004`.
`analogracingclub.com` is its own Cloudflare zone, so it needs its own tunnel ingress and DNS.

```sh
./scripts/deploy.sh      # rsync -> /srv/apps/analogracingclub, docker compose up -d --build
./scripts/add-route.sh   # tunnel ingress + Caddy block + DNS instructions for analogracingclub.com
```

The image is built in two stages (`npm run build` → `node build`). Compose passes `ORIGIN`
(default `https://analogracingclub.com`), which SvelteKit checks on form posts such as sign-in.
`deploy.sh` refuses to run unless the deploy dir's `.env` sets `BETTER_AUTH_SECRET`,
`STORE_ACCESS_KEY` and `STORE_SECRET_KEY`.

Fluree is `fluree/server`, pinned by digest to 5.0.2, and the store is `versity/versitygw` v1.12.0.
Both publish arm64 images. Neither is published through Caddy or mapped to a host port: only the
app talks to them. `FLUREE_CACHE_MAX_MB` (default 512) caps Fluree's cache on the Pi.

`add-route.sh` adds `analogracingclub.com` + `www` to the tunnel ingress (repo template and
`/etc/cloudflared/config.yml`), a Caddy site block (www → apex redirect), reloads both, then
creates the zone's CNAMEs via `cloudflared tunnel route dns` or prints the two records to add
in the dashboard (`@` and `www` → `<TUNNEL_UUID>.cfargotunnel.com`, proxied).

**Where it runs.** The stack lives in `/srv/apps/analogracingclub` on port 8004, which is what
Caddy's analogracingclub.com block proxies to, and `./scripts/deploy.sh` with no settings
deploys there from the checkout; the checkout's `.env` (gitignored) is synced in first, after a
check that it holds the stack's three required keys, so a stray one can never overwrite a good
one. The stack was first run beside the old Mongo one as `/srv/apps/analogracingclub-kg` on 8005
(`DEST=... APP_PORT=8005 ./scripts/deploy.sh`), and `sudo scripts/cutover.sh` / `--back` still
point Caddy at 8005 or 8004 should two stacks ever run side by side again. The `.env` must say
`ORIGIN=https://analogracingclub.com`, or sign-in posts are refused.

**Rollback:** remove the Caddy block + ingress rules and reload; `docker compose down` (the
named volumes are retained).

**Backup:** state lives in four volumes.

- `store-data` holds every original file. Every event graph can be rebuilt from it.
- `fluree-data` holds the ledger. What the club enters itself (seasons, championships, schedules,
  what each event is) exists nowhere else.
- `accounts` holds the sign-in file.
- `round-images` holds photos uploaded to the old site.

```sh
for v in store-data fluree-data accounts round-images; do
  docker run --rm -v "analogracingclub_$v:/src" -v "$PWD":/out alpine tar czf "/out/arc-$v-$(date +%F).tgz" -C /src .
done
```

> `docker compose down -v` destroys every volume. Use plain `docker compose down` unless you
> intend to wipe all state.

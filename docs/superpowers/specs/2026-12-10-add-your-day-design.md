# Add your day: design

Status: approved to build straight through (owner, 2026-12-10: "Write it and build it straight through").

## Why

More tracks without collecting them by hand. Today every descent on siterkep.hu comes from the owner's own archive (about 1,580 phone GPX files in `tracks/raw/all`). Anyone who skied a day with a phone app (SkiTracks, Slopes, Strava, a Samsung or Garmin export) should be able to drop the GPX in, see their own day at once, and have its ski parts join the map in the next nightly build.

## Goals

- Anyone can add a GPX after a free sign-in (a passkey, or Google). No Apple sign-in (no paid developer account).
- Before anything is sent, the sender sees their day, computed in the browser. It also works offline.
- Automatic checks keep out car rides, lift rides and GPS jumps. Tracks that pass go straight into the nightly build: no review queue.
- The originals stay on the owner's server and are never published. The map gets only cleaned ski parts: no dates, no clock times, and the start and end of the day trimmed away.
- Signed-in people can report a bad descent with a fixed reason. A report takes effect at once: the descent disappears from the map for everyone, and the next build drops it.
- The owner can mark uploads official. Official tracks cannot be reported. The whole existing archive counts as official.
- The owner has a reports list with Restore, Mark official and Delete.
- People can see and delete their own uploads, and delete their account.

## Non-goals

- No review queue, comments, likes, profiles or names.
- No FIT or TCX in this version: GPX only.
- No editing of a track. Delete it and add it again.
- Reports on segments never hide anything automatically. They go to the owner's list.

## Anti-goals (a failure even if it works)

- An original GPX, or a date, clock time, home, hotel or car park, reaching the public map or the public tile bucket.
- Any way for an upload to run code, read files or make the server fetch URLs (XML external entities, entity expansion, path tricks, oversized input).
- A sign-in that needs a password, an email address or a paid service.
- Uploaded tracks pushing the owner's phone tracks aside. They are added data. They never replace the archive.

## Constraints

- The server runs on the owner's Oracle VM (Ubuntu 24.04, arm64) beside the live group server (`live/`, port 8787). nginx already owns ports 80 and 443 there and serves a game panel: never ask to stop it. No new DNS name and no new certificate: the day server sits under the existing `live.siterkep.hu` at `/day/`.
- Python standard library, plus two Ubuntu packages installed with apt: `python3-defusedxml` (safe XML) and `python3-cryptography` (passkey and Google signature checks). No pip on the VM.
- The site is a static PWA on GitHub Pages. Its secrets live only in GitHub (R2 keys and the new `DAY_EXPORT_TOKEN`). Nothing secret ships to the browser.
- Design for phones first (375–390 px), in Hungarian and English. Build on the unified UI parts (BottomSheet, Button, ListGroup/ListRow, Segmented, StatTile, tokens, dark mode, `--ts`).
- Phone GPS stays the soul of the map. Uploaded tracks are more phone tracks of the same kind.

## Approaches considered

1. **Upload server on the VM, nightly build pulls cleaned parts (chosen).** The VM keeps originals and accounts. A token-protected export gives the nightly GitHub build the cleaned parts as GPX files beside the archive. A public hidden-list endpoint lets the app hide reported descents at once. Trade-off: one more small service to run on the VM. It reuses the existing nginx, Python style and deploy pattern.
2. **Uploads committed to the repository through a GitHub App.** No server state, but the originals would be in git history or need a separate private store. Accounts and instant report hiding would still need a server. Rejected: it breaks "keep the originals out" and still needs the VM.
3. **Third-party backend (Firebase or Supabase free tier).** Free accounts out of the box, but the originals and the owner's users go to a third party, the free tiers change, and the owner already pays for nothing on the VM. Rejected: the owner chose the VM.

## How it works

### Flow for a sender

1. More → **Add your day**. A resizable task sheet opens with a file picker ("Choose a GPX file").
2. The browser reads the file, parses it and runs the same cleaning as the server (below), all on the phone. The sheet shows **Your day at <resort>**:
   - StatTiles for descents, total drop and longest descent, with the steepest descent (avg %) as the headline;
   - the cleaned ski parts drawn on the map in the accent colour;
   - a one-line note of what was left out ("Lifts, the drive and 3 GPS jumps were left out"). This works offline. Nothing has been sent yet.
3. Footer primary: **Add to the map**. If not signed in, the sign-in sheet opens first (below). Offline: the button is disabled with the reason "You're offline".
4. After upload: **Thanks, it's in.** "Your descents join the map after tonight's update." The server's own result (descent count) is shown. If the server's checks reject the file, the sheet says why in plain words (for example, "No skiing found in this file").
5. **Your days**: a list in the same sheet (resort, date added, descents), each with Delete (destructive with inline confirm). Below it: **Sign out** and **Delete my account** (destructive with inline confirm: deletes every upload and the account).

### Sign-in

A card task sheet titled **Sign in to add tracks**:

- primary **Continue with a passkey** (WebAuthn, discoverable credential, no username);
- secondary **Continue with Google**, shown only when a Google client id is configured;
- one line on what is kept: "We keep a random account number and the tracks you add. No name, no email."

First use of a passkey creates the account. A Google sign-in creates the account on first use, keyed by an HMAC of Google's `sub` (never the email). The session is a random bearer token kept in `localStorage`, valid for 180 days and stored hashed on the server. The relying party id is `siterkep.hu`. The page origin is `https://siterkep.hu` (plus `https://www.siterkep.hu` and any origins in `DAY_ORIGINS`).

### Reporting

- On a run card (DescentSheet) of an uploaded descent (file name starts with `day-`), a plain **Report** button opens a task sheet: **What's wrong with it?** It offers one choice from fixed reasons: Not skiing (car, lift, walking) · GPS error · Wrong place · Duplicate of another track. Footer primary: **Send report**. Signing in is required. A run card of an official descent shows no Report button.
- ~~On a segment card (SegmentSheet), **Report** offers: Wrong steepness · Not a ski run · Other. It goes to the owner's list only.~~ Changed 2026-12-11 (owner): segment cards have no Report button. Segments are built from the official archive, and official things cannot be reported. Only uploaded descents can.
- Limits: 20 reports a day per account, one report per descent per account.
- Effect of a descent report: the server marks that part hidden at once. The app fetches the public hidden list on start and every 10 minutes while open, and hides those descents (lines, pieces and heat stay as built until the next build). The next nightly export leaves the part out, so the build drops it for good. Unless the owner restores it.

### Owner

Owner accounts are listed in the server's `DAY_OWNERS` (account ids). For an owner, More shows **Reports · N**. It opens a resizable sheet:

Added 2026-12-11 (owner): More has an **Account** row whenever the day server is on. Signed out it opens a plain Sign in sheet; signed in it shows the whole account id with Copy (for `DAY_OWNERS`), **Reports to review · N** for an owner, Your days, Sign out and Delete my account. `GET /day/me` (signed in) answers `{id, owner}`.


- **Reported**: each reported part, or a segment with its reason counts. Actions: **Restore** (unhide and clear reports), **Mark official** (unhide, clear reports, the whole upload becomes official), **Delete upload** (destructive confirm).
- **Recent uploads**: the last 50 uploads, with Mark official and Delete.
- Account ids are shown truncated. There are no names to show.

### Cleaning (same rules in the server and the browser)

Input: GPX only. The server is authoritative; the browser version only previews.

1. **Parse safely**:
   - At most 5 MB, 200,000 points and 50 tracks or segments.
   - Server: `defusedxml.ElementTree` with DTDs, entities and external references forbidden. Any DOCTYPE is rejected outright.
   - Browser: `DOMParser`; if the document has a doctype or a `parsererror`, reject.
   - Read only `trkpt` `lat`/`lon` attributes and the `ele` and `time` children. Everything else (names, extensions, waypoints, routes, metadata, heart rate) is ignored and never stored past the original file.
   - Points need finite lat in [-90, 90] and lon in [-180, 180], ele in [-500, 9000]. A point without a valid time makes the whole segment unusable (speeds are needed).
   - Points are sorted by time within a segment. Duplicates are dropped.
2. **GPS jumps**: a point that implies a speed over 55 m/s from the previous kept point, or a vertical rate over 15 m/s, is dropped. More than 3 such drops in a row split the segment.
3. **Moving pieces**: split a segment where the time gap is over 5 minutes.
4. **Ski parts**: walk each piece with a 30 m window gradient (as the renderer does) and a 20 s window speed. A point is downhill when the window gradient is at least 3% downward and the speed is between 1.5 and 35 m/s. Downhill runs with gaps under 40 m are merged. A ski part is a downhill run with at least 30 m drop and 150 m length. Everything else is left out: lifts (climbing), flat sections, walking and anything faster than 35 m/s sustained. A car on a mountain road is caught by a second rule: a part whose 95th-percentile speed is over 25 m/s while its mean gradient is under 6% is a road part and is left out.
5. **Privacy trim**: the first and last 300 m (along the track) of the whole day are removed before step 4, so the start and end place never appear. Times are converted to seconds since the start of each part. The date is kept only as the season (`2025-26` for a day between 1 July 2025 and 30 June 2026).
6. **Accept or reject**: an upload with no ski part is rejected ("No skiing found in this file"). One with more than 80 ski parts is rejected ("This looks like more than one day"). A day spanning more than 20 hours is rejected for the same reason.

The rules live once in each language: Python `day/clean.py` and TypeScript `frontend/src/day/clean.ts`. They are pinned to the same JSON fixtures (`tests/fixtures/day/*.json`: input points, expected part count, expected rounded drops). Both test suites read those fixtures, so the two cannot drift silently.

### Server (`day/`)

- `day/server.py`: a `ThreadingHTTPServer` on `127.0.0.1:8788`, written in the same style as `live/server.py` (CORS echo for allowed origins, client IP from the last `X-Forwarded-For` when the peer is 127.0.0.1, `LiveError`-style errors as JSON `{"error": code}`).
- Storage: `sqlite3` at `$DAY_DATA/day.db` (default `/var/lib/skimap-day`). Originals are gzip files at `$DAY_DATA/originals/<upload id>.gpx.gz`, named by random id, never by user input. Cleaned parts are stored in the database as JSON.
- Endpoints (all JSON):

  | Method and path | Who | What |
  |---|---|---|
  | `GET /day/health` | anyone | `ok` |
  | `POST /day/passkey/register/start`, `/finish` | anyone | create an account with a new passkey, get a session |
  | `POST /day/passkey/login/start`, `/finish` | anyone | sign in with a passkey |
  | `POST /day/google` | anyone | body `{credential}` (Google ID token); sign in or create the account |
  | `POST /day/logout` | signed in | end this session |
  | `DELETE /day/account` | signed in | delete the account, its sessions, uploads and originals |
  | `POST /day/uploads` | signed in | raw GPX body (`Content-Type: application/gpx+xml`); returns `{id, parts, season}` or a rejection code |
  | `GET /day/uploads` | signed in | own uploads |
  | `DELETE /day/uploads/<id>` | owner of upload, or site owner | delete the upload, its parts and its original |
  | `POST /day/reports` | signed in | `{kind: "descent" \| "segment", target, reason}` |
  | `GET /day/hidden` | anyone | `{"files": ["day-…", …]}`, cacheable for 60 s |
  | `GET /day/admin` | site owner | reported items and the last 50 uploads |
  | `POST /day/admin/<upload or part id>` | site owner | `{action: "restore" \| "official"}` |
  | `GET /day/export` | the nightly build (`Authorization: Bearer $DAY_EXPORT_TOKEN`) | every visible, non-deleted part: `{id, season, official, points: [[lat, lon, ele, t], …]}` |

- Limits:
  - 5 MB body (nginx caps at 6 MB).
  - 10 uploads a day per account and 30 per IP.
  - 5 new accounts a day per IP.
  - 20 reports a day per account.
  - 20,000 uploads in total; beyond that, uploads answer 503 until the owner raises `DAY_MAX_UPLOADS`.
  - Sign-in challenges expire after 5 minutes and are single use.
- Passkeys:
  - Attestation `none`.
  - The server verifies the client data (type, challenge, origin), the authenticator data (rpIdHash = SHA-256 of `siterkep.hu`, user present flag) and the signature with `cryptography`. It supports ES256 (-7) and RS256 (-257).
  - It parses CBOR with its own small decoder (definite lengths only, depth and size capped).
  - It stores the credential id, the COSE public key and the sign count.
- Google: the server verifies the ID token's RS256 signature against Google's published keys (`https://www.googleapis.com/oauth2/v3/certs`, cached for the time its `Cache-Control` says, at most 24 h). It checks `iss`, `aud` = `DAY_GOOGLE_CLIENT_ID`, `exp` and `iat`. Only an HMAC (with `DAY_SECRET`) of `sub` is stored.
- Configuration in an environment file `/etc/skimap-day.env` (mode 600, root): `DAY_SECRET`, `DAY_EXPORT_TOKEN`, `DAY_OWNERS`, `DAY_GOOGLE_CLIENT_ID` (optional), `DAY_ORIGINS`, `DAY_PORT=8788`, `DAY_DATA=/var/lib/skimap-day`.
- systemd unit `skimap-day.service`:
  - user `skimap`;
  - `StateDirectory=skimap-day`, `ProtectSystem=strict`, `NoNewPrivileges`, `PrivateTmp`, `MemoryMax=256M`;
  - `EnvironmentFile=/etc/skimap-day.env`.
- nginx: a `location /day/` block added to the existing `live.siterkep.hu` server (the HTTPS one certbot made), with:
  - `client_max_body_size 6m`;
  - no access log;
  - `proxy_pass http://127.0.0.1:8788`.
- Writes no access log. Logs no IPs and no account ids.

### Nightly build

- New step in `tiles.yml` before "Build and publish": `python -m tools.fetch_day`. With `DAY_URL` and `DAY_EXPORT_TOKEN` set, it downloads the export and writes each part as `tracks/raw/all/day-<part id>.gpx` in the runner's checkout (never committed). The times in those files are synthetic: the season anchor (1 February of the season's second year, 10:00 UTC) plus the part's own seconds. If the secret is missing or the server can't be reached, the step logs it and the build carries on with the archive alone.
- After the renderer runs, `build_vectors` post-processes `descents.json`: for files starting with `day-`, it sets `date` to `null` and keeps `file`, so the app can tell uploaded from official descents and map hidden files to descent ids.
- The frontend's `DescentStats` keeps `file`. A null date shows no date line.

### App changes

- `VITE_DAY_URL` (repo variable `DAY_URL`, for example `https://live.siterkep.hu/day`). Empty hides every day feature. `VITE_GOOGLE_CLIENT_ID` (repo variable `GOOGLE_CLIENT_ID`) is optional.
- The Google Identity Services script loads only when the sign-in sheet opens and the Google button is shown.
- Hidden descents are filtered on the `descents` and `pieces` layers by descent id, using the `d` ids of hidden files from `descents.json`.
- New strings in Hungarian and English for every label above.

## What the owner has to do

Set up the day server on the VM, add the nginx block, create the GitHub secret `DAY_EXPORT_TOKEN` and the variables `DAY_URL` (and `GOOGLE_CLIENT_ID` if Google sign-in is wanted), then redeploy. All steps are in `docs/setup-day.md` and in the published server guide.

## Left to the builder

- The exact HTTP status codes and error code strings, the database schema, the CBOR decoder's internals, the polling code, and the layout details inside the sheets, within the unified UI's rules.
- How the map draws the preview layer (a GeoJSON source in the accent colour, removed when the sheet closes).

## Calls made without the owner

- **Server location:** the day server lives under `live.siterkep.hu/day/`, not on a new subdomain, so no new DNS record or certificate is needed.
- **Dependencies:** `python3-defusedxml` and `python3-cryptography` from apt, instead of a hand-written XML or elliptic-curve implementation.
- **Upload needs sign-in:** uploading requires signing in, which is how per-sender limits work. The mock-up's "Sign in to add tracks" already showed this.
- **What a report hides:** a report hides one ski part, the smallest unit the map can drop. Each part is its own file in the build.
- **Segment reports:** these go to the owner only and never hide anything.
- **Privacy trim and season:**
  - the first and last 300 m of the day are trimmed;
  - only the season is kept;
  - uploaded descents show no date.
- **Session length:** 180-day sessions, with tokens in `localStorage`.
- **Limits:** 10 uploads a day per account, 20 reports a day, a 5 MB file limit and 20,000 uploads in total.

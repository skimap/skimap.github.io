# Owner Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The day server refuses a day that is already on the map, the owner can start the map build from Account, and owners get a web push when someone uploads.

**Architecture:**
- The duplicate check lives in the store, as HMAC'd fingerprints next to each upload.
- Two small stdlib-plus-`cryptography` modules talk to the outside: `day/builds.py` (GitHub Actions) and `day/webpush.py` (VAPID push without a payload). The server wires them to owner-only endpoints.
- The app gets one owner component under Account, a push helper, and a service-worker add-on imported by the generated `sw.js`.

**Tech Stack:** Python 3 stdlib, `http.server`, sqlite, `cryptography`; React 18, TypeScript, Tailwind, vite-plugin-pwa (generateSW), vitest, pytest.

**Spec:** `docs/superpowers/specs/2026-12-11-owner-tools-design.md`

## Global Constraints

- Nothing identifying is stored in clear. Fingerprints are HMACs with the server secret: `store._hmac(purpose, value)`.
- No new Python or npm packages. The VM has `cryptography` (`python3-cryptography`).
- Duplicate rule:
  - the file fingerprint matches; or
  - ≥ 80 % of the new upload's `tp` keys are among one stored upload's `tp` keys. A `tp` key is, for each 10 s bucket of absolute time, the HMAC of the bucket and the ~10 m grid cell of its first point. This catches the same recording again, not a companion on the same runs.
  - It holds across all accounts.
- Duplicate answer: 409 `duplicate`. Copy: en "This day is already on the map." / hu "Ez a nap már fent van a térképen."
- Settings: `DAY_GITHUB_TOKEN` (fine-grained, this repository only, "Actions: read and write"), and `DAY_GITHUB_REPO`, default `skimap/skimap.github.io`. The workflow is `tiles.yml` on `main`.
- Build states: `queued`, `running`, `done`, `failed`, `none`. Errors:
  - 409 `already_running`;
  - 503 `no_token`;
  - 502 `github_failed`.
- Push:
  - VAPID key in `DAY_DATA/vapid.pem` (mode 600), no payload;
  - sent in the background with a 10 s timeout;
  - a subscription answering 404 or 410 is deleted;
  - at most one push per 10 minutes;
  - at most 5 subscriptions per owner;
  - owners only.
- Notification copy: en "siterkep.hu: someone added a day. Tap to review." / hu "siterkep.hu: valaki hozzáadott egy napot. Koppints az ellenőrzéshez."
- Phone first (375–390 px). Existing UI parts are used: `ListGroup`, `ListRow`, `SwitchRow`, `Button`.
- Commits end with the two attribution lines the session gives. Files are staged by explicit path.

## Review Focus

1. An existing upload whose original no longer cleans (an older cleaner, a damaged file) during the fingerprint backfill: it is skipped, and the server still starts. (Task 1)
2. A push service that hangs or errors: the upload still answers 201 at once, and the error is swallowed. (Task 3)
3. GitHub unreachable or the token revoked: the Map build row says it could not reach GitHub, and the button stays usable. (Tasks 2, 4)
4. Two uploads of the same day at the same moment: the check and the insert run under the store lock, so the second is refused. (Task 1)
5. An owner in an iPhone Safari tab, not the Home Screen app: the switch explains "Add siterkep.hu to your Home Screen first" instead of failing. (Task 4)

---

### Task 1: Duplicate check

**Files:**
- Modify: `day/clean.py` (result gains `start`)
- Create: `day/fingerprint.py`
- Modify: `day/store.py` (schema, `add_upload`, `_drop_upload_rows`, new `backfill_fingerprints`)
- Modify: `day/server.py` (`main`: backfill thread)
- Modify: `frontend/src/day/dayState.ts` (REJECT_CODES gains `duplicate`), `frontend/src/i18n.tsx` (`day.reject.duplicate`)
- Test: `tests/test_day_clean.py`, `tests/test_day_fingerprint.py` (new), `tests/test_day_store.py`, `tests/test_day_server.py`, `frontend/src/day/dayState.test.ts`

**Interfaces:**
- Produces:
  - `clean_day(segments)["start"]`: an int, the unix seconds of the first ski part's first point.
  - `fingerprint(original: bytes, result: dict) -> Fingerprint`, a NamedTuple `(file: str, slot: int, cells: frozenset[str])`.
  - `DayStore.backfill_fingerprints(clean: Callable[[bytes], dict]) -> int`.

- [ ] **Step 1: Write failing tests**
  - `test_day_clean.py::test_result_names_the_first_ski_part_start`: for the `one_run.gpx` fixture, `result["start"]` equals the unix time of the first kept point (assert it is an int in 2000–2100 and equals `parse` time of that point).
  - `test_day_fingerprint.py`:
    - `test_same_bytes_same_file_print`;
    - `test_slot_is_five_minutes` (start 1700000000 → slot 1700000000 // 300);
    - `test_cells_are_about_100m`: two points 30 m apart share a cell, two points 300 m apart do not;
    - `test_reexport_keeps_slot_and_cells`: the same points with times shifted by 0 s and coordinates jittered by about 3 m give ≥ 80 % shared cells.
  - `test_day_store.py`:
    - `test_the_same_file_twice_is_a_duplicate`: the second `add_upload` raises `StoreError` with 409 `duplicate`, and a different account gets the same answer.
    - `test_a_reexport_of_the_day_is_a_duplicate`: same start slot ±1, 90 % of cells shared, different bytes → 409.
    - `test_a_different_day_at_the_same_place_is_not`: same cells, slot 3 away → stored.
    - `test_deleting_an_upload_frees_its_day`: delete, then the same file is stored.
    - `test_backfill_fingerprints_old_uploads_and_skips_bad_ones`:
      - insert two uploads with the fingerprints rows removed, one original corrupt;
      - `backfill_fingerprints(lambda b: clean_day(parse_gpx(b)))` returns 1, and does not raise;
      - re-uploading the good one is then 409.
  - `test_day_server.py::test_uploading_the_same_day_twice_answers_duplicate`: the second POST `/day/uploads` gets `(409, {"error": "duplicate"})`.
  - `dayState.test.ts`: `REJECT_CODES` contains `'duplicate'`, and both languages have `day.reject.duplicate` with the exact copy from Global Constraints.

- [ ] **Step 2: Run them, expect failures**
  - `python -m pytest tests/test_day_clean.py tests/test_day_fingerprint.py tests/test_day_store.py tests/test_day_server.py -q` fails: no `start`, no module `day.fingerprint`, no 409.
  - `cd frontend && npx vitest run src/day/dayState.test.ts` fails.

- [ ] **Step 3: Implement**
  - `day/clean.py`: add `"start"` (the absolute time of the first part's first point) to the returned dict. Keep the point layout `(lat, lon, ele, t-relative)`.
  - `day/fingerprint.py`:
    - `file = sha256(original).hexdigest()`;
    - `slot = result["start"] // 300`;
    - `cells = {f"{floor(lat / 0.001)}:{floor(lon / 0.0015)}" for every point of every part}`.
  - `day/store.py`:
    - New table `fingerprints(upload text not null, kind text not null, value text not null)`, with index `fingerprints_kv on fingerprints(kind, value)`.
    - Kinds: `file`, `slot`, `cell`. Values are `self._hmac(b"fp-<kind>:", str(value))`.
    - In `add_upload`, before writing anything, check under the store lock; it is already `@locked` or called from a locked method, so verify and keep it atomic:
      - the file HMAC is present, or
      - some upload has any of the slot HMACs for `slot-1, slot, slot+1`, and `|new_cells ∩ its_cells| / |new_cells| >= 0.8`.
      - Either way, raise `StoreError(409, "duplicate")`.
    - Insert the fingerprint rows in the same transaction as the parts.
    - `_drop_upload_rows` also deletes the upload's fingerprints.
    - `backfill_fingerprints(clean)`: for each upload with no `file` row, read and gunzip its original and call `clean`. On any exception, skip that upload. Insert its rows and return how many were added.
  - `day/server.py` `main`: start a daemon thread running `store.backfill_fingerprints(lambda b: clean_day(parse_gpx(b)))` before `serve_forever`.
  - Frontend: add `'duplicate'` to `REJECT_CODES`, and the two strings.

- [ ] **Step 4: Run the tests again, expect them to pass**, plus the whole day suite.
  - `python -m pytest tests/test_day_*.py -q`
  - `cd frontend && npx vitest run && npx tsc --noEmit -p .`

- [ ] **Step 5: Commit** with message `feat(day): refuse a day that is already on the map`.

---

### Task 2: Rebuild button, server side

**Files:**
- Create: `day/builds.py`
- Modify: `day/server.py` (`make_server(..., builds=None)`, routes, `main` reads env)
- Modify: `day/deploy/skimap-day.env.example`
- Test: `tests/test_day_builds.py` (new), `tests/test_day_server.py`

**Interfaces:**
- Produces:
  - `class BuildError(Exception)`, with `.status: int` and `.code: str`.
  - `class Builds(token: str, repo: str = "skimap/skimap.github.io", workflow: str = "tiles.yml", ref: str = "main", opener=urllib.request.urlopen)`:
    - `latest() -> {"state": str, "started": str | None, "finished": str | None}`;
    - `start() -> None`.
  - HTTP:
    - `GET /day/admin/build` (owner) answers 200 with `latest()`;
    - `POST /day/admin/build` (owner) answers 202 `{}`;
    - errors as in Global Constraints.

- [ ] **Step 1: Write failing tests** in `tests/test_day_builds.py`, with a fake `opener` that records requests and returns canned JSON:
  - `test_latest_maps_github_states`:
    - `queued` / `waiting` / `requested` / `pending` → `queued`;
    - `in_progress` → `running`;
    - `completed` + `success` → `done`;
    - `completed` + anything else → `failed`;
    - no runs → `none`;
    - `started` = `run_started_at`, `finished` = `updated_at` only when completed.
  - `test_latest_asks_the_tiles_workflow`: URL `https://api.github.com/repos/skimap/skimap.github.io/actions/workflows/tiles.yml/runs?per_page=1`. Headers: `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`.
  - `test_start_dispatches_on_main`: POST to `.../workflows/tiles.yml/dispatches` with body `{"ref": "main"}`.
  - `test_start_refuses_while_a_run_is_queued_or_running`: `BuildError` 409 `already_running`, and no POST is sent.
  - `test_no_token_is_503`: `Builds("")` → `BuildError` 503 `no_token` on both calls.
  - `test_github_errors_are_502`: an `HTTPError` or `URLError` from the opener → `BuildError` 502 `github_failed`.

  In `tests/test_day_server.py`, `test_build_endpoints_are_for_owners`:
  - 401 signed out, 403 for a non-owner;
  - the owner gets the fake's state;
  - POST gives 202;
  - a server made without `builds` answers 503 `no_token`.

- [ ] **Step 2: Run them, expect failures**: `python -m pytest tests/test_day_builds.py tests/test_day_server.py -q`.

- [ ] **Step 3: Implement** `day/builds.py` with the stdlib only. Then wire it into the server:
  - Add the routes before the generic `POST /day/admin/<id>` route.
  - `main` builds `Builds(env.get("DAY_GITHUB_TOKEN", "").strip(), env.get("DAY_GITHUB_REPO", "skimap/skimap.github.io"))`.
  - Map `BuildError` to `ApiError(e.status, e.code)`.
  - Add the two settings to `skimap-day.env.example`, with a comment on how to make the token: github.com → Settings → Developer settings → Fine-grained tokens, repository `skimap/skimap.github.io`, permission Actions: Read and write.

- [ ] **Step 4: Run the tests again, expect them to pass**: `python -m pytest tests/test_day_*.py -q`.

- [ ] **Step 5: Commit** with message `feat(day): owner can start the map build`.

---

### Task 3: Upload push, server side

**Files:**
- Create: `day/webpush.py`
- Modify: `day/store.py` (table `push_subs`, methods), `day/server.py` (routes; notify after upload; `make_server(..., pusher=None)`)
- Test: `tests/test_day_webpush.py` (new), `tests/test_day_store.py`, `tests/test_day_server.py`

**Interfaces:**
- Produces:
  - `class Pusher(key_path: str, subject: str = "https://siterkep.hu", opener=urllib.request.urlopen, clock=time.time)`:
    - `public_key() -> str`: the base64url of the uncompressed P-256 point, 65 bytes;
    - `headers(endpoint: str) -> dict`;
    - `send(endpoint: str) -> int` returns the HTTP status, 0 on a network error.
  - `valid_endpoint(url: str) -> bool`.
  - Store:
    - `add_push(account, endpoint)`;
    - `remove_push(account, endpoint)`;
    - `push_endpoints() -> list[str]`;
    - `drop_push(endpoint)`.
  - HTTP, all owner only:
    - `GET /day/push/key` → `{"key": str}`;
    - `POST /day/push` with `{endpoint}` → 204;
    - `DELETE /day/push` with `{endpoint}` → 204.

- [ ] **Step 1: Write failing tests**
  - `test_day_webpush.py`:
    - `test_key_is_made_once_and_kept_private`: a new `vapid.pem` gets mode 600, and a second `Pusher` on the same path gives the same `public_key()`, 87 base64url characters.
    - `test_vapid_header_verifies`:
      - `headers(ep)["Authorization"]` is `vapid t=<jwt>, k=<public_key()>`;
      - the JWT header is `{"typ":"JWT","alg":"ES256"}`;
      - claims: `aud` = scheme://host of `ep`, `exp` = clock + 12 h, `sub` = subject;
      - the raw r‖s signature verifies against the public key with `cryptography`.
    - `test_send_posts_an_empty_body`: an empty body, the headers `TTL: 86400` and `Urgency: normal`; returns the status.
    - `test_valid_endpoint`: allows https URLs on `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `web.push.apple.com` and hosts ending `.notify.windows.com`. Refuses http, other hosts, and anything over 1000 characters.
  - `test_day_store.py::test_push_subscriptions_are_capped_per_owner`: a 6th add drops that owner's oldest. `remove_push` only removes the caller's own; `drop_push` removes any.
  - `test_day_server.py`:
    - `test_push_endpoints_are_for_owners`: 401 / 403 / 204, and 400 `bad_endpoint` for an invalid URL.
    - `test_an_upload_pushes_owners_without_waiting`:
      - a fake pusher whose `send` blocks 2 s and records the endpoints;
      - the upload answers 201 in under 1 s;
      - the fake gets the owner's endpoint;
      - a second upload within 10 minutes sends nothing; the server's clock is injectable via `make_server(..., clock=)`.
    - `test_gone_subscriptions_are_dropped`: send returns 410 → `push_endpoints()` no longer lists it.

- [ ] **Step 2: Run them, expect failures**: `python -m pytest tests/test_day_webpush.py tests/test_day_store.py tests/test_day_server.py -q`.

- [ ] **Step 3: Implement**
  - `webpush.py`:
    - `ec.generate_private_key(ec.SECP256R1())`, written as PKCS8 PEM with `os.open(..., 0o600)`;
    - the JWT is signed with `ECDSA(SHA256)`, and the DER signature is turned into raw r‖s with `decode_dss_signature`, 32 bytes each;
    - `send` uses a 10 s timeout.
  - Store: table `push_subs(account text not null, endpoint text primary key, added real not null)`.
  - Server:
    - After `add_upload` succeeds, call `server.notify_upload()`. It returns at once.
    - If 600 s have passed since the last push, it starts a daemon thread that calls `pusher.send` for each `store.push_endpoints()`, and runs `drop_push` on a 404 or 410.
    - Exceptions are swallowed.
  - `main` makes `Pusher(os.path.join(DAY_DATA, "vapid.pem"))`.

- [ ] **Step 4: Run the tests again, expect them to pass**: `python -m pytest tests/test_day_*.py -q`.

- [ ] **Step 5: Commit** with message `feat(day): web push to owners when someone uploads`.

---

### Task 4: Owner tools in the app, and docs

**Files:**
- Modify: `frontend/src/day/client.ts`
- Create: `frontend/src/day/push.ts`, `frontend/public/push-sw.js`, `frontend/src/components/OwnerTools.tsx`
- Modify: `frontend/vite.config.ts` (`workbox.importScripts: ['push-sw.js']`), `frontend/src/components/AccountSheet.tsx` (render `<OwnerTools>` inside the owner section, under Reports to review), `frontend/src/components/SkiMap.tsx` (`?review=1`), `frontend/src/i18n.tsx`
- Modify: `docs/setup-day.md` (a new step "Owner tools": token, restart, notifications), `docs/superpowers/specs/2026-12-11-owner-tools-design.md` (Status: built)
- Test: `frontend/src/day/client.test.ts`, `frontend/src/day/push.test.ts` (new), `frontend/src/components/OwnerTools.test.tsx` (new), `frontend/src/ui/statusBar.test.ts` style source test for `vite.config.ts`, `frontend/e2e/smoke.mjs` (day scenario)

**Interfaces:**
- Consumes: the HTTP endpoints from Tasks 2 and 3.
- Produces:
  - `client.ts`:
    - `buildState(token) -> DayResult<{state; started; finished}>`;
    - `startBuild(token)`;
    - `pushKey(token)`;
    - `addPush(endpoint, token)`;
    - `removePush(endpoint, token)`.
  - `push.ts`:
    - `pushSupport(nav, win) -> 'ok' | 'unsupported' | 'install'`, where `install` means iOS not running standalone;
    - `enablePush(token) -> Promise<'on' | 'denied' | 'failed'>`;
    - `disablePush(token) -> Promise<void>`;
    - `pushOn() -> Promise<boolean>`.
  - `OwnerTools({token})`, plus the pure `buildLine(state, t, now) -> string`.

- [ ] **Step 1: Write failing tests**
  - `client.test.ts`: each new call hits the right method and path: `GET /day/admin/build`, `POST /day/admin/build`, `GET /day/push/key`, `POST /day/push` and `DELETE /day/push` with the body `{"endpoint": …}`.
  - `push.test.ts`:
    - `pushSupport` gives `unsupported` without `PushManager`;
    - it gives `install` for an iPhone user agent with `navigator.standalone` false;
    - it gives `ok` when standalone;
    - `enablePush` returns `denied` when `Notification.requestPermission()` resolves `denied`, and sends nothing.
  - `OwnerTools.test.tsx` (static render):
    - `buildLine` gives "Done 14:47", "Running since 15:02", "Waiting to start", "Failed 14:47", "No builds yet", and "Could not reach GitHub" for `github_failed`;
    - the render shows `data-testid="owner-build"` and a "Rebuild the map now" button, disabled when the state is queued or running;
    - the switch says "Notify me of new uploads", with the hints "Add siterkep.hu to your Home Screen first" (install) and "Not available in this browser" (unsupported).
    - Hungarian strings exist for each.
  - A source test: `vite.config.ts` contains `importScripts: ['push-sw.js']`. `public/push-sw.js` handles `push` (using `showNotification`, with both copies from Global Constraints) and `notificationclick` (opening `./?review=1`).
  - Smoke, in the day scenario, with fake routes added to `fakeDay`:
    - Account shows Map build "Done …";
    - tapping Rebuild sends `POST /day/admin/build`;
    - the button is then disabled when the fake answers running;
    - opening `DAY_SITE/?review=1` as owner opens the reports sheet.

- [ ] **Step 2: Run them, expect failures**: `cd frontend && npx vitest run` (the new tests fail).

- [ ] **Step 3: Implement.**
  - English copy:
    - "Map build"
    - "Rebuild the map now"
    - "Done {time}"
    - "Running since {time}"
    - "Waiting to start"
    - "Failed {time}"
    - "No builds yet"
    - "Could not reach GitHub"
    - "Notify me of new uploads"
    - "Add siterkep.hu to your Home Screen first"
    - "Not available in this browser"
    - "Notifications are blocked for this site"
  - Hungarian copy:
    - "Térképfrissítés"
    - "Térkép frissítése most"
    - "Kész {time}"
    - "Fut {time} óta"
    - "Indulásra vár"
    - "Sikertelen {time}"
    - "Még nem volt frissítés"
    - "A GitHub nem érhető el"
    - "Értesíts az új feltöltésekről"
    - "Előbb add hozzá a siterkep.hu-t a Főképernyőhöz"
    - "Ebben a böngészőben nem érhető el"
    - "Az értesítések le vannak tiltva ezen az oldalon"
  - Behaviour:
    - Times are local HH:MM.
    - `OwnerTools` polls `buildState` when it mounts and every 30 s while mounted.
    - `?review=1` opens the reports sheet once the session is known to be the owner, then removes the query from the URL with `history.replaceState`, keeping the hash.
    - The VAPID key goes into `applicationServerKey` as a Uint8Array.
  - Docs:
    - `setup-day.md` gets a step after 9: create the token, add `DAY_GITHUB_TOKEN`, restart, then, on the phone with the Home Screen app, Account → Notify me of new uploads → Allow.
    - The "Updating" section is unchanged.

- [ ] **Step 4: Run the tests again, expect them to pass.**
  - `cd frontend && npx vitest run && npx tsc --noEmit -p .`
  - `node e2e/smoke.mjs --site <site> --only day`, then `rm -rf /tmp/skimap-e2e-*`.

- [ ] **Step 5: Commit** with message `feat(day): owner tools in Account: map build and upload notifications`.

# Add your day Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anyone can add a GPX after a free sign-in, see their day at once in the browser, and have its cleaned ski parts join the nightly map, with reports, official tracks and an owner list.

**Architecture:**
- A stdlib Python server in `day/` (beside `live/`) on the owner's VM. It runs behind the existing nginx at `live.siterkep.hu/day/` and keeps accounts, originals and cleaned parts in SQLite and gzip files.
- The nightly GitHub build pulls the cleaned parts through a token-protected export and writes them as `day-*.gpx` beside the archive.
- The app parses and cleans the GPX in the browser for the preview, uploads it, and hides reported descents through a public hidden list.

**Tech Stack:**
- Python 3.11+ standard library, `defusedxml` and `cryptography`, tested with pytest.
- React 18, TypeScript, Tailwind 3 and MapLibre, tested with vitest (no jsdom) and the Playwright smoke at `frontend/e2e/smoke.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-10-add-your-day-design.md`

## Global Constraints

- Server: Python standard library plus `defusedxml` and `cryptography` only. It must run on Python 3.11 (CI) and 3.12 (VM, Ubuntu 24.04 apt packages `python3-defusedxml`, `python3-cryptography`).
- Never store or publish dates, clock times, names, emails, IPs or Google `sub` in clear. Store only an HMAC of `sub` with `DAY_SECRET`, keyed per purpose. Originals only at `$DAY_DATA/originals/<random id>.gpx.gz`.
- The XML parser rejects any DOCTYPE, any entity and any external reference. Limits: 5 MB body, 200,000 points, 50 segments.
- Cleaning constants (both languages, verbatim):
  - `MAX_SPEED_JUMP=55` m/s and `MAX_VRATE=15` m/s (jump rule; split after 3 jumps in a row);
  - `GAP_S=300`;
  - `GRAD_HALF_WINDOW_M=15` (30 m window), `SPEED_WINDOW_S=20`;
  - `DOWN_GRAD=0.03`, `MIN_SPEED=1.5`, `MAX_SPEED=35`;
  - `MERGE_GAP_M=40`, `MIN_PART_DROP_M=30`, `MIN_PART_LEN_M=150`;
  - `ROAD_P95_SPEED=25` with `ROAD_MAX_GRAD=0.06`;
  - `TRIM_M=300`;
  - `MAX_PARTS=80`, `MAX_DAY_H=20`.
- Season: a time in [1 July Y, 1 July Y+1) gives `"Y-(Y+1)%100"` zero-padded, e.g. `2025-26`. The synthetic time anchor is 1 February of Y+1 at 10:00 UTC.
- Server limits, verbatim:
  - 10 uploads a day per account and 30 per IP;
  - 5 new accounts a day per IP;
  - 20 reports a day per account, one per target per account;
  - `DAY_MAX_UPLOADS` default 20000;
  - challenge TTL 300 s;
  - session TTL 180 days.
- Relying party id `siterkep.hu`. Allowed origins: `https://siterkep.hu`, `https://www.siterkep.hu`, plus `DAY_ORIGINS` (comma-separated).
- Report reasons:
  - descent `not_skiing | gps_error | wrong_place | duplicate`;
  - segment `wrong_steepness | not_a_run | other`.
- App:
  - `VITE_DAY_URL` empty hides every day feature; `VITE_GOOGLE_CLIENT_ID` empty hides the Google button;
  - phones first (375–390 px), Hungarian and English, unified UI parts and tokens only (the colour guard walks `src/components` and `src/ui`), dark mode and `--ts` respected;
  - pinch zooms only the map.
- Never use or print R2 credentials. Never run the smoke with `--live`.

## Review Focus

1. A hostile GPX: a billion-laughs entity, an external entity, a DOCTYPE, a 6 MB body, 300,000 points, a NaN coordinate or a non-UTF-8 byte must give a 4xx with a code, never a 500, a hang or a file read. *(Task 1, Task 4 tests)*
2. Privacy: no output of `export`, `hidden`, `uploads` or the stored parts may contain an absolute time, a date other than the season, or a point within `TRIM_M` of the day's first or last point. *(Task 1, Task 2 tests)*
3. A replayed or cross-origin passkey assertion (wrong origin, reused challenge, wrong rpIdHash, a sign count that goes backwards while not zero) is refused. *(Task 3 tests)*
4. A reported descent of an official upload, a second report by the same account, and the 21st report of a day are refused. A restore brings the part back into `hidden` and `export`. *(Task 2, Task 4 tests)*
5. The app with `VITE_DAY_URL` empty shows no day row, no Report button and makes no request to any day URL. *(Tasks 6–9 tests and the smoke)*

---

### Task 1: Safe GPX parsing and cleaning (Python) with shared fixtures

**Files:**
- Create: `day/__init__.py`, `day/gpx.py`, `day/clean.py`, `tests/test_day_clean.py`, `tests/fixtures/day/*.json`, `tests/fixtures/day/*.gpx`
- Modify: `requirements-tiles.txt` (add `defusedxml`, `cryptography`)

**Interfaces:**
- Produces:
  - `day.gpx.parse_gpx(data: bytes) -> list[list[tuple[float, float, float, float]]]`: segments of `(lat, lon, ele, unix_time)`, sorted by time, duplicates dropped. It raises `day.gpx.GpxError(code)`, where code is one of `too_large`, `not_gpx`, `doctype`, `too_many_points`, `too_many_segments`, `bad_point`, `no_time`. A segment with any point lacking a valid time raises `no_time` only when no other segment is usable. Otherwise that segment is skipped.
  - `day.clean.Part = TypedDict{'points': list[tuple[float,float,float,int]], 'drop': float, 'length': float}`. Times are integer seconds since the part's first point.
  - `day.clean.CleanResult = TypedDict{'parts': list[Part], 'season': str, 'dropped_jumps': int, 'left_out': list[str]}`. `left_out` holds codes from `lifts | road | flat | jumps`.
  - `day.clean.clean_day(segments) -> CleanResult`. It raises `day.clean.CleanError(code)`, where code is one of `no_skiing`, `too_many_parts`, `too_long`.
  - `day.clean.season_of(unix_time: float) -> str`.
  - Fixtures: `tests/fixtures/day/<name>.json` = `{"segments": [[[lat,lon,ele,t],…]], "expect": {"parts": int, "drops": [int…] (rounded m) | null, "error": str | null}}`. They are read by both Python and TypeScript tests.

- [ ] **Step 1: Write the fixtures.** Create them with a small generator script committed as `tests/fixtures/day/make_fixtures.py`. It must be deterministic, use no randomness, and use synthetic points near 47.2N 12.7E. The fixtures:
  - `one_run`: a 2 km descent of 400 m at 12 m/s, with 300 m flat before and after → 1 part, drop ≈ 400 minus the trimmed share.
  - `lift_and_runs`: run, lift (climb 400 m at 5 m/s), run → 2 parts.
  - `car_road`: a 20 km road descending 600 m at 22–30 m/s → 0 parts, error `no_skiing`.
  - `gps_jump`: one run with 2 points teleported 2 km away → 1 part, and `dropped_jumps` = 2.
  - `gap_split`: a run with a 10-minute pause in the middle → 2 parts.
  - `flat_walk`: walking 3 km on the flat → `no_skiing`.
  - `two_days`: points 26 hours apart → `too_long`.
- [ ] **Step 2: Write failing tests** in `tests/test_day_clean.py`.
  - Each fixture gives the expected parts, drops (±2 m) or error.
  - `season_of` boundaries: 2025-06-30T23:59Z gives `2024-25` and 2025-07-01T00:00Z gives `2025-26`.
  - Privacy: no part point lies within 300 m (haversine) of the day's first or last raw point, and every part's times start at 0.
  - Parser security, using byte strings built inline. Each must raise `GpxError` with the right code and never read a file:
    - billion laughs;
    - `<!DOCTYPE gpx SYSTEM "file:///etc/passwd">`;
    - external entity `&xxe;`;
    - 6 MB of whitespace;
    - 200,001 points;
    - 51 segments;
    - `lat="nan"`;
    - `lat="95"`;
    - invalid UTF-8;
    - an HTML file.
  - A valid GPX with `<extensions>`, `<name>`, `<wpt>` and `<rte>` parses to points only.
- [ ] **Step 3: Run** `pytest tests/test_day_clean.py -q`. Expected: FAIL (module missing).
- [ ] **Step 4: Implement `day/gpx.py` and `day/clean.py`.**
  - Parse with `defusedxml.ElementTree.fromstring(data, forbid_dtd=True, forbid_entities=True, forbid_external=True)`, after a byte-level check that `b'<!DOCTYPE'` (case-insensitive) is absent.
  - Match elements by local name, so any GPX namespace (1.0 or 1.1) works.
  - Times: ISO 8601 with `Z` or an offset, with optional fractional seconds.
  - Distance: haversine with an Earth radius of 6371000.
  - Order of the cleaning steps: jumps → gap split → privacy trim on the concatenated day → downhill classification → merge → part filter → road rule → limits.
- [ ] **Step 5: Run** `pytest -q`. Expected: the new tests pass, and only the 2 known renderer failures remain.
- [ ] **Step 6: Commit:** "feat(day): safe GPX parsing and day cleaning with shared fixtures".

### Task 2: Storage, limits, reports and export

**Files:**
- Create: `day/store.py`, `tests/test_day_store.py`

**Interfaces:**
- Consumes: Task 1 `clean_day`, `parse_gpx`.
- Produces: `day.store.DayStore(path: str, secret: bytes, owners: set[str], clock=time.time, max_uploads=20000)`, with every method taking one lock. Ids are `secrets.token_urlsafe(16)`; part ids are `f"{upload_id}-{n}"`. The database has a table `accounts(id TEXT PRIMARY KEY, created TEXT /* YYYY-MM-DD UTC */, google TEXT NULL)`. The setup guide finds the owner's id with `select id, created from accounts order by rowid desc limit 5`, so keep those names.
  - Accounts and sessions:
    - `create_account(ip: str) -> str` (account id);
    - `account_for_google(sub: str, ip: str) -> str`, keyed by `hmac(secret, b"google:" + sub)`;
    - `new_session(account: str) -> str` (token; only its sha256 is stored);
    - `account_for_token(token: str) -> str | None`;
    - `end_session(token)`;
    - `delete_account(account)` deletes uploads, originals, reports and sessions.
  - Passkey credentials:
    - `add_credential(account, cred_id: bytes, cose_key: bytes, sign_count: int)`;
    - `credential(cred_id) -> (account, cose_key, sign_count) | None`;
    - `update_sign_count(cred_id, n)`.
  - Challenges: `new_challenge(kind: str) -> bytes` (32 random bytes, TTL 300 s); `take_challenge(kind, challenge: bytes) -> bool` (single use).
  - Uploads:
    - `add_upload(account, ip, original: bytes, result: CleanResult) -> dict` gives `{id, parts, season}`. It writes the gzip original. Limits raise `StoreError(429, 'upload_limit')` and `StoreError(503, 'full')`.
    - `uploads_of(account) -> list[{id, added (YYYY-MM-DD in UTC), season, parts, resort: None}]`;
    - `delete_upload(upload_id, account)` is allowed for the uploader or an owner; otherwise it raises `StoreError(403, 'forbidden')`.
  - Reports:
    - `report(account, kind, target, reason)`: target is a part id for `descent` and a free string of at most 64 characters (a segment key) for `segment`;
    - unknown reason → 400 `bad_reason`;
    - official or unknown part → 409 `not_reportable`;
    - repeat → 409 `already_reported`;
    - over the limit → 429 `report_limit`;
    - a descent report sets the part hidden.
  - Reading:
    - `hidden_files() -> list[str]` gives `"day-" + part_id` for every hidden part of a non-deleted upload;
    - `admin_view() -> {reported: [...], recent: [...]}`;
    - `admin_action(item_id, action: 'restore' | 'official')`;
    - `is_owner(account) -> bool`;
    - `export() -> list[{id: "day-"+part_id, season, official, points}]` lists only parts that are not hidden and not deleted.
  - `StoreError(status: int, code: str)`.

- [ ] **Step 1: Write failing tests** with a fake clock:
  - each limit hits at the exact number;
  - day rollover resets the limits (UTC day);
  - `delete_account` removes the original files;
  - a hidden part leaves `export` and enters `hidden_files`, and a restore reverses both;
  - `official` makes the part unreportable and clears its hidden state;
  - a session expires after 180 days;
  - a challenge can be taken only once and expires after 300 s;
  - no column or stored JSON contains `"T"` timestamps or a raw `sub`: insert a Google account, then scan the db file bytes for the sub.
- [ ] **Step 2: Run**: FAIL.
- [ ] **Step 3: Implement** with `sqlite3` (WAL mode, `check_same_thread=False`, one lock). Store the parts as JSON. Use `os.replace` for atomic writes of the original.
- [ ] **Step 4: Run** `pytest -q`: pass, plus the 2 known failures.
- [ ] **Step 5: Commit:** "feat(day): account, upload, report and export storage with limits".

### Task 3: Passkey and Google verification

**Files:**
- Create: `day/cbor.py`, `day/passkey.py`, `day/google.py`, `tests/test_day_auth.py`

**Interfaces:**
- `day.cbor.loads(data: bytes, max_depth=8, max_items=1024)`. Supports definite-length major types 0–5 and 7 (false, true, null); it decodes only enough of type 6 (tags) to reject them. Anything else raises `CborError`.
- `day.passkey`:
  - `registration_options(challenge: bytes, user_id: bytes) -> dict` is the `publicKey` options JSON with base64url strings: `rp: {id:'siterkep.hu', name:'siterkep.hu'}`, `pubKeyCredParams` −7 and −257, `authenticatorSelection: {residentKey:'required', userVerification:'preferred'}`, `attestation: 'none'`, `timeout: 300000`.
  - `verify_registration(client_data_json: bytes, attestation_object: bytes, challenge: bytes, origins: set[str]) -> (cred_id: bytes, cose_key: bytes, sign_count: int)`.
  - `login_options(challenge) -> dict`.
  - `verify_login(client_data_json, authenticator_data, signature, cose_key, stored_count, challenge, origins) -> new_count`.
  - Every failure raises `PasskeyError(code)`.
- `day.google.verify_id_token(token: str, client_id: str, keys: Callable[[], dict], now: float) -> str` returns `sub`. `keys()` returns the JWKS dict. `day.google.KeyCache(fetch=urllib)` is the production key source. It honours `max-age`, with at most 24 h.

- [ ] **Step 1: Write failing tests.** Build real test credentials with `cryptography`: an EC P-256 key and an RSA 2048 key. Encode the COSE keys with a tiny CBOR encoder kept in the test file. Build authenticatorData = `sha256('siterkep.hu') || flags(0x45 for register with attested data, 0x05 for login) || counter || [attested data]`, and clientDataJSON. Then sign. Tests:
  - happy paths for ES256 and RS256, registration and login;
  - each failure: wrong origin, wrong type, wrong challenge, wrong rpIdHash, user-present flag clear, bad signature, sign count going backwards (allowed when both are 0), unsupported alg −8;
  - CBOR: depth bomb, length 2^32, an indefinite-length item, trailing bytes;
  - Google: a valid token signed with the test RSA key and a JWKS dict; a wrong `aud`, an expired token, a wrong `iss` (both `accounts.google.com` and `https://accounts.google.com` are valid), an unknown `kid`, `alg: none` and HS256 are all refused.
- [ ] **Step 2: Run**: FAIL.
- [ ] **Step 3: Implement.** Use `cryptography`'s `ec.ECDSA(hashes.SHA256())` with a DER signature for ES256, and `padding.PKCS1v15()` with SHA-256 for RS256. Build the COSE to public key conversion from `x`/`y` (EC2, crv 1) or `n`/`e` (RSA).
- [ ] **Step 4: Run** `pytest -q`: pass.
- [ ] **Step 5: Commit:** "feat(day): passkey and Google sign-in verification".

### Task 4: HTTP server and deploy files

**Files:**
- Create: `day/server.py`, `day/deploy/skimap-day.service`, `day/deploy/skimap-day.env.example`, `day/deploy/nginx-day-location.conf`, `tests/test_day_server.py`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `day.server.make_server(port: int, origins: list[str], store: DayStore, google_client_id: str | None, google_keys, export_token: str, host='127.0.0.1')`, with the routes in the spec's endpoint table, all under `/day`. `main()` reads the env vars from the spec. `python3 -m day.server` runs it.
  - Responses: JSON bodies. Errors are `{"error": code}` with the right status. `Retry-After` is sent on 429.
  - CORS:
    - echo allowed origins;
    - allow headers `Content-Type, Authorization`;
    - allow methods `GET, POST, DELETE, OPTIONS`;
    - `Access-Control-Max-Age: 600`.
  - Upload body: read at most 5 MB from `Content-Length`. A missing or larger length gives 413 `too_large`, without reading the rest. Chunked transfer gives 411.
  - `GET /day/hidden` sends `Cache-Control: public, max-age=60`. Every other response sends `Cache-Control: no-store`.
  - Bearer auth: `Authorization: Bearer <token>`. Missing or invalid gives 401 `sign_in`.
  - Passkey flow:
    - `/register/start` returns `{options, challengeId}`; the challenge is stored;
    - `/register/finish` takes `{challengeId, clientDataJSON, attestationObject}` (base64url), creates the account (5 per IP per day) and returns `{token}`;
    - login is the same, with `{challengeId, id, clientDataJSON, authenticatorData, signature}`.
  - Export: compares the token with `hmac.compare_digest`; a mismatch gives 401.
- Deploy files:
  - `skimap-day.service`: `User=skimap`, `WorkingDirectory=/opt/skimap-live`, `ExecStart=/usr/bin/python3 -m day.server`, `EnvironmentFile=/etc/skimap-day.env`, `StateDirectory=skimap-day`, `Environment=DAY_DATA=/var/lib/skimap-day`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `MemoryMax=256M`, `Restart=always`.
  - `skimap-day.env.example`: every variable with a comment, and `openssl rand -hex 32` hints for the two secrets.
  - `nginx-day-location.conf`: the `location /day/ { … }` block, with `client_max_body_size 6m`, `client_body_timeout 30s`, `access_log off`, `proxy_pass http://127.0.0.1:8788`, `proxy_set_header X-Forwarded-For $remote_addr`, `proxy_read_timeout 30s`, plus a comment saying where to paste it.

- [ ] **Step 1: Write failing tests**, in process, on an ephemeral port, using `urllib`. Use a temporary data dir, the test keys from Task 3 (import helpers from `tests/test_day_auth.py` or move them to `tests/day_helpers.py`) and a fake Google key source. Cover:
  - a full passkey register → upload of `one_run` as GPX bytes → `GET /day/uploads` → report by a second account → `hidden` lists it → `export` without the token gives 401, and with it, the part is missing → the owner restores it → `export` has it → delete.
  - Review Focus 1 over HTTP: every hostile body gives a 4xx JSON within 2 s, and a 6 MB `Content-Length` gives 413 without the server reading the body.
  - CORS headers for an allowed origin and their absence for another origin.
  - A non-owner gets 403 on `/day/admin`.
- [ ] **Step 2: Run**: FAIL.
- [ ] **Step 3: Implement** in the style of `live/server.py`: one `Handler._route`, the `_client_ip` rule, and an hourly sweep thread for expired challenges and sessions.
- [ ] **Step 4: Run** `pytest -q`: pass.
- [ ] **Step 5: Commit:** "feat(day): upload, sign-in, report and export server with deploy files".

### Task 5: Nightly build pulls the parts

**Files:**
- Create: `tools/fetch_day.py`, `tests/test_fetch_day.py`
- Modify: `tools/build_vectors.py` (post-process `descents.json`), `.github/workflows/tiles.yml` (new step, env), `tests/test_build_vectors.py` only if a unit test of the post-processing belongs there

**Interfaces:**
- `tools.fetch_day.fetch(url: str, token: str, out_dir: Path, opener=urllib.request.urlopen) -> int` writes `day-<id>.gpx` (the id already starts with `day-`, so write `<id>.gpx`) and returns the count.
  - Each file is a minimal GPX 1.1 with one `trkseg`.
  - Its times are the season anchor plus `t`, as `YYYY-MM-DDTHH:MM:SSZ`.
  - It rejects an id not matching `^day-[A-Za-z0-9_-]{1,64}$` (path safety).
  - `main()` reads `DAY_URL` and `DAY_EXPORT_TOKEN`. If either is missing it prints "day export: skipped (not configured)" and exits 0. On any network or HTTP error it prints "day export: skipped (<reason>)" and exits 0.
- `tools.build_vectors.mark_uploaded(descents: list[dict]) -> list[dict]` sets `date: None` for records whose `file` starts with `day-`, and leaves all others untouched. Apply it where `descents.json` is written.
- tiles.yml adds a step "Tracks added by visitors", `run: python -m tools.fetch_day`, with env `DAY_URL: ${{ vars.DAY_URL }}`, `DAY_EXPORT_TOKEN: ${{ secrets.DAY_EXPORT_TOKEN }}`, before "Build and publish". It also adds a schedule `cron: "17 2 * * *"`, so the build is nightly.

- [ ] **Step 1: Write failing tests:**
  - `fetch` with a fake opener writes the right files, the right times (season `2025-26` gives `2026-02-01T10:00:00Z` at t=0) and no other fields;
  - a path-unsafe id (`../x`, `day-a/b`) is skipped;
  - a 401 or a URLError leaves 0 files and doesn't raise from `main`;
  - `mark_uploaded` nulls only the `day-` dates.
- [ ] **Step 2: Run**: FAIL. **Step 3: Implement.** **Step 4: Run** `pytest -q`: pass.
- [ ] **Step 5: Commit:** "feat(tiles): nightly build adds visitors' cleaned ski parts".

### Task 6: App foundations: cleaning in the browser, day client, hidden descents

**Files:**
- Create: `frontend/src/day/gpx.ts`, `frontend/src/day/clean.ts`, `frontend/src/day/clean.test.ts`, `frontend/src/day/client.ts`, `frontend/src/day/client.test.ts`, `frontend/src/day/hidden.ts`, `frontend/src/day/hidden.test.ts`
- Modify: `frontend/src/vite-env.d.ts` (`VITE_DAY_URL`, `VITE_GOOGLE_CLIENT_ID`), `frontend/src/map/descents.ts` (keep `file` in `DescentStats`), the map wiring that adds a filter to the `descents`/`pieces` layers (find it from `map/style.ts` and `SkiMap.tsx`), `.github/workflows/deploy.yml` (`VITE_DAY_URL: ${{ vars.DAY_URL }}`, `VITE_GOOGLE_CLIENT_ID: ${{ vars.GOOGLE_CLIENT_ID }}`), `frontend/src/components/DescentSheet.tsx` (no date line when `date` is null)

**Interfaces:**
- `parseGpx(text: string): Seg[]`, where `Seg = [number, number, number, number][]` (lat, lon, ele, unix seconds). It throws `GpxError` with the same codes as Python. Use `DOMParser` with `application/xml`. A doctype or a `parsererror` gives `not_gpx`/`doctype`. The size limit is checked by the caller on `File.size`.
- `cleanDay(segs: Seg[]): CleanResult`. The shape is the same as Python's, in camelCase: `{parts: {points, drop, length}[], season, droppedJumps, leftOut}`. It throws `CleanError(code)`.
- `DAY_URL` comes from `import.meta.env.VITE_DAY_URL`, trailing slashes stripped. `dayEnabled(): boolean`.
- `dayRequest<T>(path, init, token?)` returns `{ok: true, data: T} | {ok: false, status: number | 'offline', code?: string}`, with an 8 s timeout. It never throws.
- Functions:
  - `upload(file: Blob, token)`;
  - `myUploads(token)`;
  - `deleteUpload(id, token)`;
  - `report(kind, target, reason, token)`;
  - `hiddenFiles()`;
  - `admin(token)`;
  - `adminAction(id, action, token)`;
  - `logout(token)`;
  - `deleteAccount(token)`.
- `hiddenDescentIds(files: string[], stats: DescentStats[]): number[]`.
- `useHiddenDescents(stats): number[]` fetches on mount and every 10 minutes, but only when `dayEnabled()`. The map applies `['!', ['in', ['get', 'd'], ['literal', ids]]]` combined with any existing filter on the `descents` and `pieces` layers.

- [ ] **Step 1: Write failing tests:**
  - `clean.test.ts` runs every `tests/fixtures/day/*.json`, through `import.meta.glob('../../../tests/fixtures/day/*.json', {eager: true})`, with the same expectations as Python;
  - parser tests (in vitest, `DOMParser` is not available without jsdom): structure `parseGpx` around a small `parseXml` dependency, test the pure point extraction against a minimal fake document, and leave the real parse to the smoke;
  - client status mapping, with a fetch stub;
  - `hiddenDescentIds`;
  - with `VITE_DAY_URL` empty, `dayEnabled()` is false and the hook never calls fetch.
- [ ] **Step 2: Run** `npx vitest run src/day`: FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run && npx tsc --noEmit && npm run build`: pass.
- [ ] **Step 5: Commit:** "feat(day): browser cleaning, day client and hiding reported descents".

### Task 7: Sign-in (passkey and Google)

**Files:**
- Create: `frontend/src/day/auth.ts`, `frontend/src/day/auth.test.ts`, `frontend/src/components/SignInSheet.tsx`, `frontend/src/components/SignInSheet.test.tsx`
- Modify: `frontend/src/i18n.tsx`, `frontend/src/ui/icons.tsx` (a passkey icon, if needed)

**Interfaces:**
- `b64url.encode(buf: ArrayBuffer): string` and `b64url.decode(s: string): ArrayBuffer`.
- `passkeyRegister(): Promise<AuthResult>` and `passkeyLogin(): Promise<AuthResult>`, where `AuthResult = {ok: true, token: string} | {ok: false, code: 'cancelled' | 'unsupported' | 'offline' | string}`. Each calls `/day/passkey/.../start`, runs `navigator.credentials.create/get` with decoded options, then calls `/finish`.
- `googleSignIn(credential: string): Promise<AuthResult>`.
- `loadGoogle(clientId, onCredential)` adds `https://accounts.google.com/gsi/client` once and renders the button into a given element.
- Session helpers:
  - `getToken(): string | null`, from `localStorage` key `skimap.day.token`, wrapped in try/catch;
  - `setToken(t: string | null)`;
  - `useDaySession(): {token, signedIn, signOut()}`.
- `SignInSheet({open, onClose, onSignedIn: (token) => void})`:
  - a card `BottomSheet`, `kind="task"`, title `t('day.signIn.title')` ("Sign in to add tracks" / "Jelentkezz be a pályák hozzáadásához");
  - primary `t('day.signIn.passkey')` (Continue with a passkey / Folytatás azonosítókulccsal). It tries login first; if no credential is found or the user cancels with nothing chosen, it offers `t('day.signIn.create')` (Create a passkey / Azonosítókulcs létrehozása) as the next primary;
  - secondary Google, rendered by GIS, only when `VITE_GOOGLE_CLIENT_ID` is set;
  - a `text-subhead text-ink-2` line with `t('day.signIn.kept')`;
  - errors appear in a `text-danger` line: unsupported, offline, failed.

- [ ] **Step 1: Write failing tests:**
  - `b64url` round trip;
  - `passkeyLogin` with stubbed `fetch` and `navigator.credentials` sends the right finish body and stores nothing until it succeeds;
  - a cancel (`NotAllowedError`) maps to `cancelled`;
  - the sheet markup shows the Google slot only with a client id, and the kept line.
- [ ] **Step 2–4:** Run to FAIL, implement, then run `npx vitest run && npx tsc --noEmit && npm run build` until it passes.
- [ ] **Step 5: Commit:** "feat(day): sign in with a passkey or Google".

### Task 8: Add your day sheet

**Files:**
- Create: `frontend/src/components/DaySheet.tsx`, `frontend/src/components/DaySheet.test.tsx`, `frontend/src/day/preview.ts` (map preview layer), `frontend/src/day/summary.ts`, `frontend/src/day/summary.test.ts`
- Modify: `frontend/src/components/sheets.ts` (SheetIds `day`, `signIn`), `frontend/src/components/MoreSheet.tsx` (row `day`, shown only when `dayEnabled()`, placed after route), `frontend/src/components/SkiMap.tsx`, `frontend/src/i18n.tsx`, `frontend/src/ui/icons.tsx` (an upload or plus icon)

**Interfaces:**
- `summarize(result: CleanResult, resortName: string | null) -> {descents, totalDrop, longest, steepestAvg}`.
- The resort name comes from the nearest resort in the existing resort list, if one lies within 15 km of the first part's first point; otherwise none.
- `DaySheet({open, onClose, token, onNeedSignIn, map})`:
  - a resizable task sheet titled `t('day.title')` (Add your day / Napod hozzáadása);
  - states: pick → preview → sending → done | rejected, and an error state.
  - **Pick:** a `Button` primary "Choose a GPX file" that triggers a hidden `<input type=file accept=".gpx,application/gpx+xml">`, plus a line saying the file is checked on the phone first. Files over 5 MB are refused before reading.
  - **Preview:**
    - title line "Your day at <resort>", or "Your day";
    - a grid of 4 `StatTile`s (descents, total drop m, longest m, steepest avg %);
    - the left-out line;
    - the map shows the parts through `preview.ts` (a GeoJSON source `day-preview`, a line layer in `var(--accent)` resolved to a hex from `getComputedStyle`, removed on close);
    - footer primary "Add to the map". Not signed in → `onNeedSignIn`. Offline → disabled, with the reason line.
  - **Done:** "Thanks, it's in", plus "Your descents join the map after tonight's update".
  - **Rejected:** the plain reason for each code (`no_skiing`, `too_many_parts`, `too_long`, `not_gpx`, `doctype`, `too_large`, `upload_limit`, `full`, `sign_in`) in both languages.
  - **Your days:** a `ListGroup` when signed in (resort or "Your day", added date, descents), each row with a destructive Delete with inline confirm.
  - Below it: plain Sign out, and destructive "Delete my account" with an inline confirm.
- More row `day`: label `t('more.day')` (Add your day / Napod hozzáadása).

- [ ] **Step 1: Write failing tests:**
  - `summarize` on a fixture result;
  - DaySheet markup in each state (pass the state in through a test-only prop or split the body as PinCard did), including the 4 StatTiles, the reject messages for each code in English, and no day row in More when `VITE_DAY_URL` is empty;
  - `moreRows` gets a `day` flag.
- [ ] **Step 2–4:** Run to FAIL, implement, then run vitest, tsc and build until they pass.
- [ ] **Step 5: Commit:** "feat(day): add your day sheet with an on-phone preview".

### Task 9: Reports and the owner's list

**Files:**
- Create: `frontend/src/components/ReportSheet.tsx`, `frontend/src/components/ReportSheet.test.tsx`, `frontend/src/components/ReportsSheet.tsx`, `frontend/src/components/ReportsSheet.test.tsx`
- Modify: `DescentSheet.tsx` (Report button for `file` starting with `day-`), `SegmentSheet.tsx` (Report button, when day is enabled), `sheets.ts` (`report`, `reports`), `MoreSheet.tsx` (row `reports` with the count as its value, owner only), `SkiMap.tsx`, `i18n.tsx`

**Interfaces:**
- `ReportSheet({open, onClose, kind: 'descent' | 'segment', target: string, token, onNeedSignIn})`:
  - a card task sheet titled `t('report.title')` (What's wrong with it? / Mi a baj vele?);
  - a `ListGroup` of radio rows: `role="radio"`, inside a `role="radiogroup"`, with the reasons for the kind;
  - footer primary `t('report.send')` (Send report / Jelentés küldése), disabled until a reason is chosen, with the reason line `t('report.pick')`;
  - on success: "Thanks. It's hidden from the map now." for a descent, or "Thanks. The site owner will look at it." for a segment;
  - error codes map to plain lines (`already_reported`, `report_limit`, `not_reportable`, `sign_in`, offline).
  - The descent target is the part id: `file` without the `day-` prefix and the `.gpx` suffix. The segment target is the segment's key from `SegmentStats` (`k`).
- Owner detection: `GET /day/admin` returns 200 for an owner and 403 otherwise. Call it once after sign-in and keep the result in the session hook.
- `ReportsSheet({open, onClose, token})`:
  - a resizable info sheet titled `t('reports.title')` (Reports / Jelentések);
  - two `ListGroup`s, "Reported" and "Recent uploads", rows with reason counts, season and parts;
  - actions per row: secondary Restore, secondary Mark official, destructive Delete upload with inline confirm.
  - The list refreshes after each action.
- After a successful descent report, the app adds the file to its hidden set at once, without waiting for the poll.

- [ ] **Step 1: Write failing tests:**
  - Report button presence: shown for a `day-` file; absent for an official file and when day is disabled;
  - the reasons per kind, and Send disabled until a reason is chosen;
  - ReportsSheet markup with sample admin data;
  - the More row only for an owner.
- [ ] **Step 2–4:** Run to FAIL, implement, then run vitest, tsc and build until they pass.
- [ ] **Step 5: Commit:** "feat(day): report a descent or segment, and the owner's reports list".

### Task 10: Setup guide, smoke and docs

**Files:**
- Create: `docs/setup-day.md`
- Modify: `frontend/e2e/smoke.mjs`, `README.md` (one short section linking the guide), `docs/setup-live.md` (a pointer to setup-day for the nginx block)

**Interfaces:**
- `docs/setup-day.md` is a step-by-step guide in the voice of `docs/setup-live.md`, covering:
  - apt packages;
  - copying `day/` to `/opt/skimap-live/` (beside `live/`);
  - creating `/etc/skimap-day.env` from the example, with `openssl rand -hex 32` for `DAY_SECRET` and `DAY_EXPORT_TOKEN`;
  - finding your own account id for `DAY_OWNERS` (sign in once on the site, then `sudo sqlite3 /var/lib/skimap-day/day.db "select id, created from accounts order by rowid desc limit 5"`; the newest is yours; needs `sudo apt install -y sqlite3`);
  - installing the unit;
  - pasting the nginx block into the HTTPS server block certbot created, then `nginx -t` and reload;
  - health checks;
  - the GitHub secret `DAY_EXPORT_TOKEN` and the variables `DAY_URL` and `GOOGLE_CLIENT_ID`;
  - creating a free Google OAuth client id (Google Cloud console → APIs & Services → Credentials → OAuth client ID → Web application, authorised JavaScript origins `https://siterkep.hu` and `https://www.siterkep.hu`; no secret is needed);
  - redeploying;
  - updating;
  - backing up `/var/lib/skimap-day`;
  - removing;
  - what is stored.
- Smoke: a `day` scenario with Playwright routes standing in for the day server (no real server):
  - a build with `VITE_DAY_URL=https://day.invalid/day`;
  - More shows "Add your day";
  - picking `tests/fixtures/day/one_run.gpx` shows the preview with 1 descent and draws the `day-preview` layer;
  - Add to the map without a token opens the sign-in sheet;
  - with a token in `localStorage`, the upload POST is answered by the route and the done state shows;
  - a hostile GPX (a DOCTYPE) shows the not-GPX line;
  - a hidden list containing a descent's file removes that descent from rendered features (`queryRenderedFeatures` on `descents` does not include the id);
  - with `VITE_DAY_URL` empty: no day row, and the page makes no request to `day.invalid`;
  - screenshots at 390×844, light and dark: pick, preview, sign-in, report and reports sheets, saved to `/tmp/claude-0/s/548310603789/scratchpad/day-final/`.
- [ ] **Step 1: Write** the guide, then check every path, unit name, variable and command against the code from Tasks 2–5.
- [ ] **Step 2: Add the smoke scenario.** Run `npx vitest run && npx tsc --noEmit && npm run build`, then `node e2e/smoke.mjs --site /tmp/claude-0/s/548310603789/scratchpad/site-net`. Expected: pass. A failure only at `offline sun` is a known flake: run once more and report both.
- [ ] **Step 3: Commit:** "docs(day): server setup guide; smoke the add-your-day flow".

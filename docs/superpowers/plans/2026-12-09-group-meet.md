# Group Meet-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One shared meeting point per live group, with each member's phone-computed ETA to it, "Route me there" into the existing router and follow bar, and "Send to group" from a planned route.

**Architecture:** The Python live server keeps `meet` and a per-member `eta` as group state (in memory, like everything else). Each phone works out its own ETA with the existing router (or the follow bar's time left) just before each 15 s post. The client feature appears only when a server response carries the `meet` key. Logic lives in two pure units (`live/eta.ts`, `live/meetLogic.ts`); the components and `SkiMap.tsx` only wire them.

**Tech Stack:** Python 3 stdlib (`live/server.py`, pytest); React 18 + TypeScript + MapLibre + Tailwind, vitest (no jsdom; `renderToStaticMarkup` and pure helpers); Playwright smoke (`frontend/e2e/smoke.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-09-group-meet-design.md`

## Global Constraints

- Server is Python **stdlib only**, in memory, no access log (`live/server.py`). Until the owner copies the new `server.py` to the VM and restarts the service, the app must behave exactly as today: the feature shows only when a response carries the `meet` key (`supportsMeet`).
- Polling stays at **15 s** (`INTERVAL_MS`). ETAs are worked out on the phone, **at most once per post**, never on the server. No extra data or battery cost for a group with no meeting point (do not load the routes data for ETAs unless a meet exists).
- Meet fields: `lat`, `lon`; `label` 0–40 characters, plain text, trimmed; `mode` one of `"fastest"`, `"blue"`, `"red"` (default `"fastest"`); `noLifts` boolean (default false); `by` setter's member id; response carries `age` in seconds instead of `set`.
- `eta`: integer seconds **0 to 86 400**, or null. Meet expires **3 h** (10 800 s) after it was set, or with the group. Bodies stay up to **1 KB** (`MAX_BODY`). PUT shares the **1 per 5 s** limit with posts (`POST_INTERVAL`).
- ETA rules: only with a fix no older than **60 s**; plan from the fix to the meet with the meet's `mode` and `noLifts`; null if no route or the start snaps more than **300 m** from the fix; a member within **50 m** straight-line posts `0`; a member following a route to the meet uses the follow bar's `timeLeft`.
- Phones first: design at **375–390 px**; tap targets `min-h-11`; text inputs 16 px (the smoke's `inputsReadable` fails below that). Names and labels are always rendered as text nodes, never HTML.
- Copy: the 14 `meet.*` keys in the spec's table, hu and en, verbatim.
- Tests follow the existing style: no jsdom; pure helpers and `renderToStaticMarkup`. Run Python with `pytest -q`; frontend with `cd frontend && npx vitest run`, `npx tsc --noEmit`, `npm run build`.
- **Another agent is editing files right now** (UI polish): `frontend/index.html`, `frontend/src/index.css`, `MapView.tsx`, `BottomSheet.tsx`, `RouteSheet.tsx`, `smoke.mjs`. `git status` also shows uncommitted edits in `GroupChip.tsx`, `SkiMap.tsx`, `OfflineChip.tsx` and `main.tsx`. Plan was written against the current working tree; `RouteSheet.tsx`, `GroupChip.tsx`, `SkiMap.tsx` and `smoke.mjs` may have small unrelated changes by the time a task runs. Re-read each file before editing, make minimal localized edits, never revert others' hunks, and stage only this task's hunks (`git add -p`) in files that hold someone else's changes. Do not edit `MapView.tsx`, `BottomSheet.tsx`, `index.css` or `index.html`.

## Review Focus

Inputs and conditions the spec implies that no spec test names, most likely first. Each has its pinning test in the owning task.

1. **Old server (no `meet` key), and a 404 on the new calls.** The client's `failure()` maps 404 to `'ended'`, which would end the group. `setMeet`/`clearMeet` must map 404 to `'offline'`; with no `meet` key nothing meet-related shows. (Task 2, Task 6)
2. **Set within 5 s of an automatic post.** PUT shares the limit, so a third of taps would 429. The server must not let a PUT refresh position age; the session retries once after 5 s. (Task 1, Task 2)
3. **Odd label text.** Control or bidi characters (the server rejects them like names), emoji at the 40-character edge, pasted markup, a pin label up to 60 characters. The client cleans before sending; the UI renders text only. (Task 1, Task 3, Task 5)
4. **Wrong or stale ETA.** A member whose last post is old must not show "3 min"; an ETA over 86 400 s must not be sent (the server would 400 and the post would fail); old ETAs must not survive a moved or cleared meet. (Task 1, Task 3)
5. **Banner edge cases.** Setter already left the group; my own set; a moved point while I follow to the old one; already following to the new one; clear then identical re-set. (Task 3)

---

### Task 1: Server meet state, ETA field and endpoints (with the setup doc)

**Files:**
- Modify: `live/server.py` (`Store`, `Handler._route`, `do_PUT`, `do_OPTIONS`)
- Modify: `docs/setup-live.md` (the existing "Updating the server" section, intro line, "What is stored")
- Test: `tests/test_live_server.py`

**Interfaces:**
- Consumes: existing `Store.post`, `_is_id`, `_number`, `LiveError`, test helpers `body()`, `Clock`, `err()`, `call()`, `base` fixture (M1, M2).
- Produces (Python): constants `MEET_TTL = 10800`, `LABEL_MAX = 40`, `ETA_MAX = 86400`, `MODES = ("fastest", "blue", "red")`.
  `Store.post(gid, body, ip) -> dict` now reads optional `eta`; every response (post, set_meet) is
  `{"members": [{id, name, lat, lon, acc, age, eta}], "meet": None | {lat, lon, label, mode, noLifts, by, age}, "now": int}`.
  `Store.set_meet(gid: str, body: object) -> dict` (body `{member, lat, lon, label?, mode?, noLifts?}`), `Store.clear_meet(gid: str, member: str) -> None`.
  HTTP: `PUT /g/<id>/meet` -> 200 same body; `DELETE /g/<id>/meet?member=<id>` -> 204. Errors: non-member or unknown group `403 {"error":"not_member"}`; bad label `400 bad_label`; other bad input `400 bad_request`; rate limit `429 too_fast` with `Retry-After`.

- [ ] **Step 1: Write the failing tests** in `tests/test_live_server.py` (add `meet_body(member=M1, **over)` helper returning `{"member": member, "lat": 47.2, "lon": 12.7, "label": "Top", "mode": "blue", "noLifts": True}` updated with `over`):

```python
def test_post_without_eta_still_works(store):          # old-style client
    out = store.post(store.create("ip"), body(), "ip")
    assert out["members"][0]["eta"] is None and out["meet"] is None

def test_eta_round_trip_and_bounds(store, clock):
    gid = store.create("ip")
    assert store.post(gid, {**body(), "eta": 360}, "ip")["members"][0]["eta"] == 360
    clock.t += 5
    assert store.post(gid, {**body(), "eta": 0}, "ip")["members"][0]["eta"] == 0
    clock.t += 5
    assert store.post(gid, {**body(), "eta": 86400}, "ip")["members"][0]["eta"] == 86400
    clock.t += 5
    assert store.post(gid, {**body(), "eta": None}, "ip")["members"][0]["eta"] is None

@pytest.mark.parametrize("bad", [-1, 86401, 1.5, "5", True, [], {}])
def test_eta_validation_400(store, bad):
    assert err(store.post, store.create("ip"), {**body(), "eta": bad}, "ip").status == 400

def test_eta_dropped_with_position(store, clock):
    gid = store.create("ip")
    store.post(gid, {**body(M1), "eta": 100}, "ip")
    clock.t += 601
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert [m["id"] for m in out["members"]] == [M2]
    clock.t += 5
    assert store.post(gid, body(M1), "ip")["members"][0]["eta"] is None   # M1 re-added without the old eta

def test_set_meet_round_trip_and_age(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    out = store.set_meet(gid, meet_body(label="  Gipfelbahn top "))
    assert out["meet"] == {"lat": 47.2, "lon": 12.7, "label": "Gipfelbahn top", "mode": "blue",
                           "noLifts": True, "by": M1, "age": 0}
    clock.t += 30
    assert store.post(gid, body(M2, "Bela"), "ip")["meet"]["age"] == 30

def test_set_meet_defaults(store):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    m = store.set_meet(gid, {"member": M1, "lat": 47.2, "lon": 12.7})["meet"]
    assert (m["label"], m["mode"], m["noLifts"]) == ("", "fastest", False)

def test_replace_and_clear_reset_etas(store, clock):
    gid = store.create("ip")
    store.post(gid, {**body(M1), "eta": 100}, "ip"); store.post(gid, {**body(M2, "Bela"), "eta": 200}, "ip")
    clock.t += 5
    out = store.set_meet(gid, meet_body(M2, label="B"))          # replaces: by changes, etas reset
    assert out["meet"]["by"] == M2 and [m["eta"] for m in out["members"]] == [None, None]
    clock.t += 5
    store.post(gid, {**body(M1), "eta": 50}, "ip")
    store.clear_meet(gid, M1)
    clock.t += 5
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert out["meet"] is None and all(m["eta"] is None for m in out["members"])

def test_non_member_and_unknown_group_403(store):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    assert err(store.set_meet, gid, meet_body(M2)).status == 403
    assert err(store.clear_meet, gid, M2).status == 403
    assert err(store.set_meet, "C" * 22, meet_body()).status == 403      # unknown group: phones recreate it by posting

@pytest.mark.parametrize("patch,code", [
    ({"label": "x" * 41}, "bad_label"), ({"label": "a‮b"}, "bad_label"), ({"label": "a\nb"}, "bad_label"),
    ({"label": 5}, "bad_label"), ({"mode": "green"}, "bad_request"), ({"noLifts": "yes"}, "bad_request"),
    ({"lat": 91}, "bad_request"), ({"lon": "x"}, "bad_request"), ({"lat": None}, "bad_request"),
])
def test_set_meet_validation(store, patch, code):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    e = err(store.set_meet, gid, meet_body(**patch))
    assert (e.status, e.code) == (400, code)

def test_label_boundary_40_ok_and_emoji_counts_as_one(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    assert store.set_meet(gid, meet_body(label="x" * 40))["meet"]["label"] == "x" * 40
    clock.t += 5
    assert store.set_meet(gid, meet_body(label="\U0001F3BF" * 40))["meet"]["label"] == "\U0001F3BF" * 40

def test_meet_expires_after_3h(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip"); store.set_meet(gid, meet_body())
    clock.t += 10800
    assert store.post(gid, body(M1), "ip")["meet"] is not None      # alive at exactly 3 h
    clock.t += 6                                                     # 10 806 s after it was set
    assert store.post(gid, body(M1), "ip")["meet"] is None

def test_sweep_drops_expired_meet(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip"); store.set_meet(gid, meet_body())
    clock.t += 10801
    store.sweep()
    assert store.groups[gid]["meet"] is None

def test_meet_shares_rate_limit_with_posts(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 3
    e = err(store.set_meet, gid, meet_body()); assert (e.status, e.retry_after) == (429, 2)
    clock.t += 2
    store.set_meet(gid, meet_body())
    clock.t += 3
    assert err(store.post, gid, body(M1), "ip").status == 429       # the PUT counts against posting

def test_set_meet_does_not_refresh_position_age(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 6
    store.set_meet(gid, meet_body(M1))
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert next(m for m in out["members"] if m["id"] == M1)["age"] == 6
```

HTTP tests (use `base`, `call`, `ORIGIN`): `test_http_meet_round_trip` (POST group, post M1, `PUT /g/<gid>/meet` 200 with `json["meet"]["by"] == M1`; `DELETE /g/<gid>/meet?member=<M1>` -> `(204, b"")`; same DELETE by `M2` -> 403; `?member=bad` -> 400; PUT `raw=b"not json"` -> 400; PUT with 1025 bytes -> 413); `test_preflight_allows_put` (OPTIONS with `Access-Control-Request-Method: PUT` -> `"PUT" in h["Access-Control-Allow-Methods"]` and `"DELETE"` still in it); `test_delete_member_path_still_leaves` (`DELETE /g/<gid>/<M1>` -> 204 and a later post by M2 lists only M2).

- [ ] **Step 2: Run to verify failure:** `pytest -q tests/test_live_server.py` -> new tests FAIL (`set_meet` missing, `eta` KeyError); existing tests still PASS.

- [ ] **Step 3: Implement in `live/server.py`.**
  - `_new_group` stores `"meet": None`. Member record gains `"eta"` and `"req"` (time of the member's last post or meet request). The 5 s check in `post` uses `known["req"]`; `t` (position time, TTL, `age`) changes only on posts. Add module helpers `_eta(value) -> int | None` (int only, not bool, 0..ETA_MAX, else `LiveError(400, "bad_request")`) and `_label(value) -> str` (absent -> `""`; str, strip, `len <= LABEL_MAX` by code points, no Unicode category Cc/Cf, else `LiveError(400, "bad_label")`).
  - Factor the response into `Store._view(group, now) -> dict` (drops an expired meet first: `now - meet["set"] > MEET_TTL`).
  - `set_meet`: validate body (member id, lat/lon via `_number` and ranges, `mode in MODES` default `"fastest"`, `noLifts` bool default False) before the lock; under the lock expire stale members, require member present (else `LiveError(403, "not_member")`, also for an unknown group), apply the `POST_INTERVAL` rule on `req` (429 `too_fast`, `retry_after=ceil(wait)`), store `{lat, lon, label, mode, noLifts, by, set: now}`, set every member's `eta` to None, set `req = now` and `group["touched"] = now`.
  - `clear_meet`: ids valid (400), member present (403), set `meet = None`, every `eta = None`; no rate limit. `sweep` also clears expired meets.
  - `Handler`: `PUT /g/<id>/meet` (same body reading/JSON handling as POST), `DELETE /g/<id>/meet` reading `member` from the query via `urllib.parse.parse_qs` (missing -> 400) checked **before** the existing leave branch; add `do_PUT`; `Access-Control-Allow-Methods: "GET, POST, PUT, DELETE, OPTIONS"`.

- [ ] **Step 4: Run to verify pass:** `pytest -q tests/test_live_server.py` -> all PASS.

- [ ] **Step 5: Update `docs/setup-live.md`.** The "Updating the server" section already exists (it says `scp -r live`, restart). Edit it to: copy `server.py` (`scp live/server.py ubuntu@VM_IP:/opt/skimap-live/live/server.py`; keep the `scp -r live` form for unit/Caddy changes), `sudo systemctl restart skimap-live`, then check `curl https://live.siterkep.hu/health` prints `ok`; add one sentence that the meeting-point feature stays hidden until this update is done; add "and the meeting point" to the sentence listing what a restart forgets (phones recreate their group but a meeting point must be set again). In "What is stored" add: a meeting point and each member's ETA (seconds) live in memory, the point is forgotten 3 hours after it was set. Verify: `grep -n "server.py\|/health\|meeting point" docs/setup-live.md` shows all three edits.

- [ ] **Step 6: Commit**
```bash
git add live/server.py tests/test_live_server.py docs/setup-live.md
git commit -m "feat(live): meeting point and member ETA on the group server"
```

---

### Task 2: Client and session meet support

**Files:**
- Modify: `frontend/src/live/client.ts`, `frontend/src/live/session.ts`
- Modify (fixtures only): `frontend/src/live/session.test.ts`, `frontend/src/map/liveLayer.test.ts`, `frontend/src/components/GroupSheet.test.tsx` (every `Member` literal gains `eta: null`; `npx tsc --noEmit` lists them)
- Test: `frontend/src/live/client.test.ts`, `frontend/src/live/session.test.ts`

**Interfaces:**
- Consumes: Task 1's HTTP contract; `Mode` and `LatLon` from `../route/graph`.
- Produces (`client.ts`):
```ts
export interface Member { id; name; lat; lon; acc; age: number; eta: number | null }   // existing fields kept
export interface Meet { lat: number; lon: number; label: string; mode: Mode; noLifts: boolean; by: string; age: number }
export interface PostOk { members: Member[]; meet: Meet | null | undefined }   // undefined: old server
export type MeetFailure = LiveFailure | 'not-member'
export type MeetInput = {lat: number; lon: number; label: string; mode: Mode; noLifts: boolean}
export function parseMeet(raw: unknown): Meet | null | undefined   // undefined only for undefined input; null for null or malformed
export function postPosition(group, me: {...existing; eta: number | null}): Promise<PostOk | LiveFailure>
export function setMeet(group: string, member: string, meet: MeetInput): Promise<PostOk | MeetFailure>   // PUT /g/<group>/meet
export function clearMeet(group: string, member: string): Promise<'ok' | MeetFailure>   // DELETE /g/<group>/meet?member=<member>
```
  (`session.ts`):
```ts
export type EtaSource = (meet: Meet, fix: {at: LatLon; t: number}, now: number) => number | null
export type MeetResult = 'ok' | 'busy' | 'offline' | 'not-member'
LiveState += { meet: Meet | null; supportsMeet: boolean }
SessionDeps += { setMeet: typeof setMeet; clearMeet: typeof clearMeet }
LiveSession.setEtaSource(fn: EtaSource | null): void
LiveSession.setMeet(m: MeetInput): Promise<MeetResult>
LiveSession.clearMeet(): Promise<MeetResult>
```

- [ ] **Step 1: Write failing client tests** (replace the `returns members on 200` expectation by `{members: [{...,eta: null}], meet: undefined}`):
  - `reads eta and meet`: 200 `{members:[{...,eta:360}], meet:{lat:47.2,lon:12.7,label:'Top',mode:'blue',noLifts:true,by:'a',age:4}}` -> `toEqual({members:[{...,eta:360}], meet:{...}})`.
  - `meet null stays null, absent is undefined, malformed (mode:'green') reads as null`.
  - `sends eta in the post body`: fetch mock captures `JSON.parse(init.body).eta === 360`.
  - `setMeet`: asserts URL ends `/g/<id>/meet`, `init.method === 'PUT'`, body has `member` plus the meet fields; `it.each([[403,'not-member'],[429,'busy'],[404,'offline'],[500,'offline']])`; network error -> `'offline'`; 200 without `members` -> `'offline'`.
  - `clearMeet`: URL `/g/<id>/meet?member=<member>`, method `DELETE`; 204 -> `'ok'`; 403 -> `'not-member'`; 404 -> `'offline'` (never `'ended'`).

- [ ] **Step 2: Write failing session tests** (extend `setup()` with `setMeet`/`clearMeet` mocks; default `post` returns `{members:[mem('a')], meet: undefined}`):
  - `a reply without the meet key leaves supportsMeet false`; `a reply with meet exposes it and supportsMeet true`; `meet: null keeps supportsMeet true, meet null`.
  - `posts eta null while there is no meet`; `posts the eta source's answer while a meet exists`: after a reply with a meet and `setFix(47,19,5)`, source mock returns 420, next post body `eta === 420`, source called with `(meet, {at:[47,19], t: <now at setFix>}, now)` exactly once per post.
  - `posts eta null without an eta source or without a fix`.
  - `setMeet calls the dep with (G, member, input) and shows the reply meet at once`; `setMeet without supportsMeet returns 'offline' and does not call`.
  - `setMeet retries once after 5 s when busy`: first dep reply `'busy'`, `await s.advance(5000)`, second `PostOk` -> resolves `'ok'`, dep called twice.
  - `setMeet 'not-member' posts again at once and returns 'not-member'` (post call count +1).
  - `clearMeet clears the meet on ok and keeps it on failure`.
  - `stop forgets the meet and supportsMeet; a setMeet reply that lands after stop is ignored`.

- [ ] **Step 3: Run:** `cd frontend && npx vitest run src/live` -> new tests FAIL (missing exports), no unrelated failures.

- [ ] **Step 4: Implement `client.ts`.** Normalise members in one `parseMembers` (missing `eta` -> null). `failure()` stays unchanged for `postPosition`/`createGroup`; add a `meetFailure(status)` used by `setMeet`/`clearMeet` (`403 -> 'not-member'`, `404 -> 'offline'`, else `failure(status)`). `setMeet` shares the body parsing with `postPosition`; a PUT 200 whose `meet` is `undefined` is `'offline'`.

- [ ] **Step 5: Implement `session.ts`.** `setFix` also records the fix time `this.deps.now()`. `send()` computes `eta = state.meet && fix && etaSource ? etaSource(state.meet, {at, t}, now) : null` once per post and sends it; replace `Array.isArray(res)` by an object check and set `{members, meet: res.meet ?? null, supportsMeet: res.meet !== undefined}`. `setMeet` guards on group and `supportsMeet`, ignores the reply if `epoch` changed, retries once on `'busy'` via `deps.setTimer(…, BUSY_RETRY_MS)`, calls `this.tick()` on `'not-member'`, never changes `status`, collapses `'ended'|'full'` to `'offline'`. `start`, `stop` and `fail` reset `meet: null, supportsMeet: false`. `defaultSession` passes the real `setMeet`/`clearMeet`.

- [ ] **Step 6: Run:** `cd frontend && npx vitest run src/live src/map/liveLayer.test.ts src/components/GroupSheet.test.tsx && npx tsc --noEmit` -> PASS, no type errors.

- [ ] **Step 7: Commit**
```bash
git add frontend/src/live frontend/src/map/liveLayer.test.ts frontend/src/components/GroupSheet.test.tsx
git commit -m "feat(live): client and session support for the meeting point and ETA posting"
```

---

### Task 3: Strings and the two pure units (ETA; banner, sort, everyone)

**Files:**
- Modify: `frontend/src/i18n.tsx` (14 `meet.*` keys in both `hu` and `en`)
- Create: `frontend/src/live/eta.ts`, `frontend/src/live/meetLogic.ts`
- Test: `frontend/src/i18n.test.ts` (create), `frontend/src/live/eta.test.ts`, `frontend/src/live/meetLogic.test.ts`

**Interfaces:**
- Consumes: `Meet`, `Member` (Task 2); `route`, `snap`, `RouteGraph`, `RouteResult`, `LatLon`, `Mode` from `../route/graph`; `NO_FIX_S` from `../route/follow`.
- Produces (`eta.ts`):
```ts
export const ARRIVED_M = 50, FIX_MAX_AGE_MS = 60_000, SNAP_MAX_M = 300, ETA_MAX_S = 86_400
export function metres(a: LatLon, b: LatLon): number                       // haversine
export interface Planner { route(from: LatLon, to: LatLon, mode: Mode, opts: {noLifts: boolean}): RouteResult; snapDist(at: LatLon, mode: Mode): number | null }
export function planner(g: RouteGraph): Planner                             // wraps route() and snap(g, p, mode)?.dist
export interface EtaInput {
  meet: Pick<Meet, 'lat' | 'lon' | 'mode' | 'noLifts'>
  fix: {at: LatLon; t: number} | null            // t in ms, same clock as now
  now: number
  planner: Planner | null                        // null: routes data not loaded
  following: {to: LatLon; timeLeft: number; at: number} | null   // follow bar progress, at = ms of its last report
}
export function computeEta(i: EtaInput): number | null
```
  (`meetLogic.ts`):
```ts
export const LABEL_MAX = 40, STALE_ETA_S = 300
export type EtaView = {kind: 'there'} | {kind: 'min'; min: number} | {kind: 'away'; metres: number} | {kind: 'unknown'}
export function memberEta(m: Member, meet: Pick<Meet, 'lat' | 'lon'>, elapsed?: number): EtaView
export function sortByEta(others: Member[], meet: Pick<Meet, 'lat' | 'lon'>, elapsed?: number): Member[]   // latest first
export function everyoneMin(members: Member[], meet: Pick<Meet, 'lat' | 'lon'>, elapsed?: number): number | null
export function cleanLabel(s: string | null): string                        // strip Cc/Cf, trim, at most 40 code points
export function meetKey(m: Meet): string
export interface BannerMemory { seen: string | null; at: LatLon | null }
export interface Banner { kind: 'set' | 'moved'; name: string; label: string }   // label '' when untitled; name '?' when the setter is gone
export function nextBanner(mem: BannerMemory, meet: Meet | null | undefined, members: Member[], me: string, followTo: LatLon | null): {memory: BannerMemory; banner: Banner | null}
export function autoGoReady(pending: LatLon | null, planned: {to: LatLon} | null): boolean
export function meetRouteStart(meet: Pick<Meet, 'lat' | 'lon' | 'mode' | 'noLifts'>, nonce: string): {key: string; initial: {to: LatLon; mode: Mode; noLifts: boolean}}
```

- [ ] **Step 1: Write failing tests.**
  - `i18n.test.ts`: for each of the 14 keys `STRINGS.hu[k]` and `STRINGS.en[k]` are non-empty and have the same `{placeholder}` set; spot checks `STRINGS.en['meet.routeMe'] === 'Route me there'`, `STRINGS.hu['meet.everyone'] === 'Mindenki ott lesz kb. {min} perc múlva'`, `STRINGS.en['meet.chip'] === 'Meet · {min} min'`, `STRINGS.hu['meet.setBy'] === '{name} állította be · {ago}'`.
  - `eta.test.ts` (planner is a fake with `route` and `snapDist` spies; `OK(total)` builds `{ok:true, steps:[], total, lifts:0, steepest:null, steepestEst:false}`; offsets in degrees: 1 m = 1/111195 deg latitude):
    - `fix exactly 60 000 ms old is used, 60 001 is null`; `no fix -> null`.
    - `49 m from the meet -> 0 even with planner null; 51 m -> asks the planner`.
    - `route total 540.4 -> 540`, and `planner.route` was called with `(fix.at, [meet.lat, meet.lon], 'blue', {noLifts: true})`.
    - `{ok:false,reason:'no-route'} -> null`; `snapDist 301 -> null and route not called`; `snapDist 300 -> uses the route`; `snapDist null -> null`; `planner null -> null`.
    - `total 90000 -> null` (over the server's 86 400 cap), `total 86400 -> 86400`.
    - following: `to` 20 m from the meet, `timeLeft 212.6`, `at = now - 5000` -> `213` and `planner.route` not called; `at = now - 30000` (NO_FIX_S) -> ignored, planner used; `to` 80 m from the meet -> planner used; `timeLeft 90000 -> null`.
  - `meetLogic.test.ts` (member helper with `eta`, `age`, `lat`, `lon`; meet at `47, 12`):
    - `memberEta`: `eta 360, age 0 -> {min:6}`; `eta 360, age 120 -> {min:4}`; `eta 30 -> {min:1}`; `eta 100, age 400 (stale) with position 1200 m away -> {away, metres≈1200}`; `eta 0 -> there`; `no eta, 40 m away -> there`; `no eta, 1200 m away -> away`; `no eta, no position -> unknown`; `elapsed` adds to age.
    - `sortByEta` returns `[9 min, 5 min, away 1200 m, unknown, there]` for those five members given in a shuffled order.
    - `everyoneMin`: members `[there, 5 min, 9 min]` -> `9`; all there -> `null`; only away/unknown -> `null`.
    - `cleanLabel('a‮b\n') === 'ab'`; `cleanLabel('  Top ') === 'Top'`; `cleanLabel(null) === ''`; 50 emoji -> 40 emoji, no broken surrogate (`Array.from(out).length === 40`).
    - `nextBanner` (start with `{seen:null, at:null}`; helper `go(mem, meet, over?)`): (a) first meet by another member -> `{kind:'set', name:'Anna', label:'Top'}` and `memory.seen === meetKey(meet)`; (b) same meet again -> `banner null`; (c) other member moves it -> `kind 'set'`; (d) `by === me` -> no banner but `seen` updated; (e) setter not in `members` -> `name '?'`; (f) `followTo` within 50 m of `memory.at` (the previous point) and the point changed -> `kind 'moved'`; (g) following to a point 200 m from the old one -> `'set'`; (h) `followTo` within 50 m of the **new** point -> no banner; (i) `meet null` -> `memory {seen:null, at:null}`, no banner, and the same meet set again afterwards banners again; (j) `meet undefined` -> memory unchanged, no banner.
    - `autoGoReady([47,12], {to:[47,12]}) === true`; `(…, null) === false`; `(null, {to}) === false`; 6 m apart -> `false`.
    - `meetRouteStart({lat:47,lon:12,mode:'red',noLifts:true}, 'n1')` -> `initial` equals `{to:[47,12], mode:'red', noLifts:true}` (no `from`), and keys for nonces `'n1'`/`'n2'` differ.

- [ ] **Step 2: Run:** `cd frontend && npx vitest run src/i18n.test.ts src/live/eta.test.ts src/live/meetLogic.test.ts` -> FAIL (modules missing).

- [ ] **Step 3: Add the 14 keys to `i18n.tsx`** with the exact hu/en text from the spec's copy table (`meet.here`, `meet.send`, `meet.label`, `meet.set`, `meet.routeMe`, `meet.clear`, `meet.setBy`, `meet.banner`, `meet.moved`, `meet.everyone`, `meet.there`, `meet.away`, `meet.chip`, `meet.untitled`).

- [ ] **Step 4: Implement `eta.ts`.** Order in `computeEta`: no fix or `now - fix.t > FIX_MAX_AGE_MS` -> null; within `ARRIVED_M` of the meet -> 0; fresh `following` (`now - at < NO_FIX_S * 1000`) whose `to` is within `ARRIVED_M` of the meet -> `round(timeLeft)`; `planner` null -> null; `snapDist` null or `> SNAP_MAX_M` -> null; route not ok -> null; `round(total)`. Any result over `ETA_MAX_S` -> null (so a post is never rejected).

- [ ] **Step 5: Implement `meetLogic.ts`.** `memberEta`: stale (`age + elapsed > STALE_ETA_S`) skips posted ETAs (distance or unknown); else position within `ARRIVED_M` or `eta === 0` -> there; else `eta` -> `{min: max(1, round((eta - age') / 60))}`; else distance or unknown. `sortByEta` ranks min (descending) < away (descending metres) < unknown < there, stable otherwise. `meetKey` joins `lat.toFixed(5)`, `lon.toFixed(5)`, `label`, `mode`, `noLifts`, `by`. `nextBanner` shows a banner only for a changed key set by someone else, per tests (a)-(j); `memory.at` is the meet's `[lat, lon]`.

- [ ] **Step 6: Run:** `cd frontend && npx vitest run src/i18n.test.ts src/live && npx tsc --noEmit` -> PASS.

- [ ] **Step 7: Commit**
```bash
git add frontend/src/i18n.tsx frontend/src/i18n.test.ts frontend/src/live/eta.ts frontend/src/live/eta.test.ts frontend/src/live/meetLogic.ts frontend/src/live/meetLogic.test.ts
git commit -m "feat(live): meet strings, ETA unit, banner/sort/everyone logic"
```

---

### Task 4: The meeting point on the map (flag marker and tap)

**Files:**
- Create: `frontend/src/map/meetLayer.ts`, `frontend/src/components/useMeetMarker.ts`
- Modify: `frontend/src/components/GroupControl.tsx` (`useLive` return value)
- Test: `frontend/src/map/meetLayer.test.ts`

**Interfaces:**
- Consumes: `Meet`, `MeetInput`, `MeetResult` (Task 2); `LiveSession.setMeet/clearMeet/setEtaSource`; `meet.untitled` string.
- Produces:
```ts
// map/meetLayer.ts   (source `meet`, image `meet-flag`, layers `meet-flag` and `meet-label`)
export function meetFeatures(meet: {lat: number; lon: number; label: string} | null, untitled: string): FeatureCollection<Point>
export function flagImage(): {width: 32; height: 32; data: Uint8Array}      // RGBA: pole in columns 0-3, cloth right of it in rows 0-15
export function setMeetMarker(map: maplibregl.Map, meet: {lat: number; lon: number; label: string} | null, untitled: string): void   // throws while the style loads, like its siblings
export function onMeetTap(map: maplibregl.Map, fn: () => void): () => void   // generic map click; fires when the flag layer is under the tap
// components/useMeetMarker.ts
export function useMeetMarker(map: maplibregl.Map | null, meet: Meet | null | undefined, onTap: () => void): void
// useLive() return additionally:
//   meet: Meet | null; supportsMeet: boolean; canMeet: boolean   // canMeet = sharing && supportsMeet
//   setMeet(m: MeetInput): Promise<MeetResult>; clearMeet(): Promise<MeetResult>
//   setEtaSource(fn: EtaSource | null): void
```

- [ ] **Step 1: Write failing tests** (`meetLayer.test.ts`, with a small fake map recording `addSource/addImage/addLayer/moveLayer/setData` calls):
  - `meetFeatures(null, 'Meeting point')` -> `features: []`; `{lat:47.5, lon:12.25, label:'Top'}` -> geometry `{type:'Point', coordinates:[12.25, 47.5]}`, `properties.label === 'Top'`; label `''` -> `'Meeting point'`; label `'<b>x</b>'` stays literally `'<b>x</b>'`.
  - `flagImage`: `data.length === 32*32*4`; alpha at (x=1,y=31) and (1,0) is 255 (pole); (10,4) is 255 (cloth); (31,31) and (10,28) are 0.
  - `setMeetMarker(map, null, u)` on a map with no `meet` source makes no calls; with a meet: one `addImage('meet-flag', …)`, layers added in order `['meet-flag','meet-label']`, `setData` receives the feature, and **both layers are moved to the top** (`moveLayer` called with each id and no `beforeId`) so the flag sits above the live dots; a second call does not add the image or layers again but moves them again.
  - `onMeetTap`: with `getLayer` returning undefined the callback never fires; with a layer and `queryRenderedFeatures` returning `[{}]` it fires once; returning `[]` it does not; the returned function removes the listener.

- [ ] **Step 2: Run:** `cd frontend && npx vitest run src/map/meetLayer.test.ts` -> FAIL.

- [ ] **Step 3: Implement `meetLayer.ts`.** Symbol layer `meet-flag` with `icon-image: 'meet-flag'`, `icon-anchor: 'bottom-left'`, `icon-allow-overlap: true`; symbol layer `meet-label` beside it (text-anchor left, halo like `marker-label`, `text-allow-overlap: true`, `Noto Sans Medium`). `onMeetTap` registers a generic `map.on('click', …)` (MapView's own click handler is registered first and may select a descent under the flag; the group sheet opened afterwards becomes the top sheet and clears that selection, so MapView is not touched).

- [ ] **Step 4: Implement `useMeetMarker` and the `useLive` additions.** The hook mirrors the pin marker effect in `SkiMap.tsx`: draw in a try/catch, redraw on `styledata` when `meet && !map.getSource('meet')`, clear on null, register `onMeetTap`, label for untitled from `useLang().t('meet.untitled')`. `useLive` returns `meet`, `supportsMeet`, `canMeet`, `setMeet`, `clearMeet`, `setEtaSource` straight from the session (`null`-safe when `session` is null).

- [ ] **Step 5: Run:** `cd frontend && npx vitest run src/map && npx tsc --noEmit` -> PASS.

- [ ] **Step 6: Commit**
```bash
git add frontend/src/map/meetLayer.ts frontend/src/map/meetLayer.test.ts frontend/src/components/useMeetMarker.ts frontend/src/components/GroupControl.tsx
git commit -m "feat(live): meeting point flag on the map and live hook plumbing"
```

---

### Task 5: Group sheet meet card, ETAs, chip and banner components

**Files:**
- Create: `frontend/src/components/MeetCard.tsx`, `frontend/src/components/MeetBanner.tsx`
- Modify: `frontend/src/components/GroupSheet.tsx` (`GroupBodyProps`, `GroupBody`, `GroupSheetProps`, `GroupSheet`), `frontend/src/components/GroupChip.tsx`
- Test: `frontend/src/components/MeetCard.test.tsx`, `frontend/src/components/MeetBanner.test.tsx`, `frontend/src/components/GroupSheet.test.tsx`, `frontend/src/components/GroupChip.test.tsx`

**Interfaces:**
- Consumes: `memberEta`, `sortByEta`, `everyoneMin`, `Banner` (Task 3); `Meet`; strings from Task 3; existing `ageText`, `format`, `STRINGS`.
- Produces:
```ts
// MeetCard.tsx
export function etaText(v: EtaView, lang: Lang): string        // there -> meet.there; min -> route.minutes; away -> meet.away with {km} one decimal (comma in hu); unknown -> ''
export function MeetCard(p: {lang: Lang; meet: Meet; setterName: string; ago: string; everyoneMin: number | null; onRouteMe?: () => void; onClear: () => void}): JSX.Element
// MeetBanner.tsx
export function bannerTop(offline: boolean): string
export default function MeetBanner(p: {banner: Banner; onRoute?: () => void; onDismiss: () => void}): JSX.Element
// GroupBodyProps +=  meet?: Meet | null; onRouteMeetMe?: () => void; onClearMeet?: () => void
// GroupSheetProps += same three
// GroupChip props += meet?: {min: number | null} | null
```

- [ ] **Step 1: Write failing tests.**
  - `MeetCard.test.tsx`: `etaText({kind:'there'},'en') === 'there ✓'`; `{min:6}` en `'6 min'`, hu `'6 perc'`; `{away, metres:1234}` en `'1.2 km away'`, hu `'1,2 km-re'`; unknown `''`. Card markup: shows the label, `Set by Anna · 5 min ago`, header `Everyone there in ~9 min` only when `everyoneMin` is 9 (absent for null), a `Route me there` button only when `onRouteMe` is given, always `Clear`; empty label shows `Meeting point`; hostile label and setter name are escaped (`&lt;img`, no `<img`); Hungarian `Útvonal oda` / `Törlés`.
  - `MeetBanner.test.tsx`: `kind 'set'` en: `Anna set a meeting point: Gipfelbahn top`; `kind 'moved'`: `Meeting point moved`; empty label uses `Meeting point`; no `Route me there` button without `onRoute`; has a close button (`aria-label` from `pin.close`); hostile name escaped; `data-testid="meet-banner"` and `role="status"` present; `bannerTop(false)` and `bannerTop(true)` return two different strings, each containing `env(safe-area-inset-top)` and `sm:`.
  - `GroupSheet.test.tsx` additions: with `meet` set, others are ordered latest ETA first (`Bob` 9 min before `Cy` 5 min before `Dee` there ✓) and the ETA text shows instead of the distance; my own row shows my ETA; without `meet` the existing age ordering and distance are unchanged (all existing tests keep passing); the card is above the Invite button; `Route me there` is absent when `onRouteMeetMe` is not given; a member name `<img src=x>` stays escaped in the list and in the card.
  - `GroupChip.test.tsx` additions (default language is Hungarian): `meet {min: 9}` -> contains `Találkozó · 9 perc` and not `Megosztva`; `meet {min: null}` -> contains `Találkozó` and not `Megosztva`; `noPosition` still wins over a meet; `status 'offline'` still shows `Csoport offline`.

- [ ] **Step 2: Run:** `cd frontend && npx vitest run src/components/MeetCard.test.tsx src/components/MeetBanner.test.tsx src/components/GroupSheet.test.tsx src/components/GroupChip.test.tsx` -> new tests FAIL.

- [ ] **Step 3: Implement.** `MeetCard`: bordered card at the top of the sheet, buttons `min-h-11` side by side (primary Route me there, quiet Clear), the card gets `ago` as a string so it does not import from `GroupSheet` (no import cycle). `GroupBody`: when `meet` is set render the card above Invite, `ago = ageText(meet.age + elapsed, t)`, setter name `members.find(m => m.id === meet.by)?.name ?? '?'`, `everyoneMin(members, meet, elapsed)`; each row shows `etaText(memberEta(...))` **in place of the distance-from-me column** (phone width: name, ETA, age) and others use `sortByEta`; without a meet nothing changes. `GroupSheet` passes the three new props through. `GroupSheet.metresBetween` delegates to `metres` from `live/eta.ts`. `GroupChip`: text `format(t('meet.chip'), {min})` or `t('meet.untitled')` when `min` is null, after the offline and noPosition cases. `MeetBanner`: full-width on phones (`left-2 right-2`), `sm:right-auto sm:w-[380px]`, text `line-clamp-2 break-words`, Route me there `min-h-11`, close button `w-11 h-11`; it reads `isOffline`/`subscribeOffline` itself (as `GroupChip` does) and positions with `bannerTop(offline)` one row below the group chip (phone `calc(152px+env(safe-area-inset-top))`, `calc(192px+…)` with the offline chip; `sm:` equivalents `100px`/`140px`).

- [ ] **Step 4: Run:** `cd frontend && npx vitest run src/components && npx tsc --noEmit` -> PASS.

- [ ] **Step 5: Commit** (use `git add -p` for `GroupChip.tsx`)
```bash
git add frontend/src/components/MeetCard.tsx frontend/src/components/MeetCard.test.tsx frontend/src/components/MeetBanner.tsx frontend/src/components/MeetBanner.test.tsx frontend/src/components/GroupSheet.tsx frontend/src/components/GroupSheet.test.tsx frontend/src/components/GroupChip.tsx frontend/src/components/GroupChip.test.tsx
git commit -m "feat(live): group sheet meet card, ETAs, chip text and banner"
```

---

### Task 6: Entry points that set the meeting point (Meet here, Send to group)

**Files:**
- Create: `frontend/src/components/MeetSetCard.tsx`
- Modify: `frontend/src/components/sheets.ts` (`SheetId`), `frontend/src/components/PinCard.tsx`, `frontend/src/components/RouteSheet.tsx` (`RouteBodyProps`, `RouteSheetProps`), `frontend/src/components/SkiMap.tsx`
- Test: `frontend/src/components/sheets.test.ts`, `frontend/src/components/MeetSetCard.test.tsx`, `frontend/src/components/PinCard.test.tsx`, `frontend/src/components/RouteSheet.test.tsx`

**Interfaces:**
- Consumes: `useLive().canMeet`, `.setMeet`, `.meet`, `cleanLabel`, `LABEL_MAX` (Task 3/4); `MeetInput`, `MeetResult`.
- Produces:
```ts
// sheets.ts
export type SheetId = … | 'meetSet'          // behaves like 'info'/'group': keeps `route` and `follow`
// MeetSetCard.tsx
export function MeetSetBody(p: {lang: Lang; label: string; onLabel: (v: string) => void; onSet: () => void; onCancel: () => void}): JSX.Element
export default function MeetSetCard(p: {open: boolean} & Omit<Parameters<typeof MeetSetBody>[0], 'lang'>): JSX.Element
// PinBodyProps += onMeetHere?: () => void        // button shown only when given, for dropped and shared pins
// RouteBodyProps += onSendToGroup?: () => void   // in the share row, only with an ok route
// RouteSheetProps += onSendToGroup?: (m: {at: LatLon; mode: Mode; noLifts: boolean}) => void
```

- [ ] **Step 1: Write failing tests.**
  - `sheets.test.ts`: `openSheet(NO_SHEETS, 'meetSet')` -> `{top:'meetSet', route:false, follow:false}`; opened over `{top:'route', route:true, follow:false}` keeps `route: true` and `routeCovered` is true; `closeSheet(that, 'meetSet')` -> `{top:'route', route:true, follow:false}`; while following, closing it gives `{top:null, route:true, follow:true}`.
  - `MeetSetCard.test.tsx`: body markup has an input with `maxLength="40"`, `placeholder="Where? (e.g. Gipfelbahn top)"`, the value `Gipfelbahn top` when passed, a `Set` button and a `Cancel` button (`route.cancel`); Hungarian placeholder `Hol? (pl. Gipfelbahn teteje)` and button `Beállítás`; the input class contains `text-[16px]`; a label with markup is escaped.
  - `PinCard.test.tsx`: `Meet here` button present when `onMeetHere` is passed for both `editable: true` and `false`; absent otherwise; hu `Találkozó itt`. Existing assertions (button counts, texts) still pass.
  - `RouteSheet.test.tsx`: `Send to group` appears with `onSendToGroup` and an ok result, not without a result or without the prop; hu `Küldés a csoportnak`.

- [ ] **Step 2: Run:** `cd frontend && npx vitest run src/components/sheets.test.ts src/components/MeetSetCard.test.tsx src/components/PinCard.test.tsx src/components/RouteSheet.test.tsx` -> new tests FAIL.

- [ ] **Step 3: Implement the components.** `MeetSetCard` is a `BottomSheet` labelled `t('meet.here')` with `useBackClose(open, onCancel)`, input styled like `PinCard`'s `FIELD`. `PinBody` adds a QUIET `meet.here` button in the existing button row. `RouteBody` adds a QUIET `meet.send` button to the share row (renders that row when any of the three callbacks exist). `RouteSheet` builds `onSendToGroup` only when `to` and an ok `computed` exist, passing `{at: to, mode, noLifts}`.

- [ ] **Step 4: Wire in `SkiMap.tsx`** (minimal hunks). State `meetDraft: {at: LatLon; label: string; mode: Mode; noLifts: boolean} | null`; effect clears it when `sheets.top !== 'meetSet'` (the pin and the pin sheet are cleared by the existing effect as soon as another sheet is on top, so the draft carries the point). Pin: `onMeetHere={live.canMeet ? () => openMeetSet(pin.at, cleanLabel(pin.label), 'fastest', false) : undefined}`. Route: `onSendToGroup={live.canMeet ? m => openMeetSet(m.at, '', m.mode, m.noLifts) : undefined}`. Both open the same card (a label is needed for the point to be useful; this routes "Send to group" through the confirmation instead of setting at once). Set: `live.setMeet({lat, lon, label: cleanLabel(draft.label), mode, noLifts}).then(r => r === 'ok' ? hide('meetSet') : showToast(r === 'busy' ? 'live.busy' : 'live.offline'))`; the card stays open on failure. Render `{live.enabled && <MeetSetCard …/>}`.

- [ ] **Step 5: Run:** `cd frontend && npx vitest run && npx tsc --noEmit` -> PASS.

- [ ] **Step 6: Commit** (`git add -p` for `SkiMap.tsx` and `RouteSheet.tsx`)
```bash
git add frontend/src/components/MeetSetCard.tsx frontend/src/components/MeetSetCard.test.tsx frontend/src/components/sheets.ts frontend/src/components/sheets.test.ts frontend/src/components/PinCard.tsx frontend/src/components/PinCard.test.tsx frontend/src/components/RouteSheet.tsx frontend/src/components/RouteSheet.test.tsx frontend/src/components/SkiMap.tsx
git commit -m "feat(live): Meet here on pins and Send to group on routes"
```

---

### Task 7: Route me there, the banner, ETA wiring and the group sheet card

**Files:**
- Create: `frontend/src/components/useMeet.ts`
- Modify: `frontend/src/components/FollowLayer.tsx`, `frontend/src/components/SkiMap.tsx`
- Test: none new (pure parts are covered in Tasks 3 and 5; behaviour is pinned by Task 8's smoke). Verification is `tsc`, the whole vitest suite and the build.

**Interfaces:**
- Consumes: `useLive()` result (`meet`, `members`, `me`, `elapsed`, `setEtaSource`, `clearMeet`, `canMeet`), `computeEta`, `planner` (Task 3), `nextBanner`, `autoGoReady`, `meetRouteStart`, `everyoneMin` (Task 3), `MeetBanner`/`GroupSheet` props (Task 5), `loadRoutes`, `tileUrl`, `Manifest`, `RouteSheetProps.onComputed`.
- Produces:
```ts
// FollowLayerProps += onProgress?: (p: {timeLeft: number; at: number} | null) => void   // after each route/follow change: barInfo(route, follow, now).timeLeft, at = Date.now(); null when route is null
// useMeet.ts
export function useMeet(a: {
  live: ReturnType<typeof useLive>; manifest: Manifest
  following: boolean; followTo: LatLon | null
  progress: React.MutableRefObject<{timeLeft: number; at: number} | null>
}): {banner: Banner | null; dismissBanner: () => void}
```

- [ ] **Step 1: Implement `FollowLayer.onProgress`.** An effect on `[route, follow]` reports `barInfo(route, follow, Date.now()).timeLeft` and `Date.now()`; reports `null` when `route` is null. Existing props and behaviour unchanged.

- [ ] **Step 2: Implement `useMeet`.**
  - Load the routes graph with `loadRoutes(tileUrl(manifest, 'routes'))` only while `live.meet` is set and `manifest.routes` exists; a failure leaves the graph null (ETA null, distance shown).
  - `live.setEtaSource((meet, fix, now) => computeEta({meet, fix, now, planner: graph ? planner(graph) : null, following: following && followTo && progress.current ? {to: followTo, ...progress.current} : null}))`, re-set when the graph or `following`/`followTo` change; cleared (`null`) on unmount.
  - Banner: `memory` in a ref, run `nextBanner(memory, live.meet, live.members, live.me, following ? followTo : null)` in an effect on `[live.meet, live.members]`; a non-null result sets the banner state, `live.meet === null` clears it; `dismissBanner` clears it. Reset the memory when the status is not sharing.

- [ ] **Step 3: Wire in `SkiMap.tsx`.**
  - `useMeetMarker(map, live.meet, openGroup)` (Task 4).
  - `const progress = useRef(null)`, `FollowLayer onProgress={p => { progress.current = p }}`, cleared in an effect when `!following`.
  - `routeToMeet(meet)`: `setRouteStart({...meetRouteStart(meet, String(Date.now()))})` and `show('route')`, `setPendingGo(following ? null : [meet.lat, meet.lon])`, `dismissBanner()`. Effect: `if (pendingGo && autoGoReady(pendingGo, planned)) { setPendingGo(null); go() }`; another effect clears `pendingGo` when `sheets.route` is false. Already following: the new `RouteSheet` key replans through the existing re-route path and no Go is issued. If no route exists the route sheet stays open with its normal "no way" message and nothing is followed.
  - `GroupSheet` gets `meet={live.meet}`, `onRouteMeetMe={manifest.routes && live.meet ? () => routeToMeet(live.meet) : undefined}`, `onClearMeet={() => void live.clearMeet().then(r => r !== 'ok' && showToast('live.offline'))}`. `MeetBanner` renders for `banner` with `onRoute` only when `manifest.routes`, `onDismiss={dismissBanner}`. `GroupChip` gets `meet={live.meet ? {min: everyoneMin(live.members, live.meet, live.elapsed)} : null}`.
  - Clearing never touches a follow in progress (no code path stops following on a cleared meet).

- [ ] **Step 4: Run:** `cd frontend && npx tsc --noEmit && npx vitest run && npm run build` -> no type errors, all tests PASS, build succeeds.

- [ ] **Step 5: Commit** (`git add -p` for `SkiMap.tsx`)
```bash
git add frontend/src/components/useMeet.ts frontend/src/components/FollowLayer.tsx frontend/src/components/SkiMap.tsx
git commit -m "feat(live): Route me there, meeting point banner and ETA sharing"
```

---

### Task 8: End-to-end smoke for the meeting point

**Files:**
- Modify: `frontend/e2e/smoke.mjs` (inside `liveScenario` only, between the `live: Bence sees Anna` and `live: Anna stops` steps; other agent edits this file, so re-read first and keep the change local)

**Interfaces:**
- Consumes: the finished feature; existing smoke helpers `routePair()` (returns `{from, to}` as `[lat, lon]` from `routes.json`; needs `manifest.routes`), `check`, `step`, `mapReady`, `inputsReadable`, `open`/`listed` helpers inside `liveScenario`, `A`/`B` phones (`.c` context, `.page`), `window.__map`.
- Produces: new steps in `liveScenario`; the scenario still ends with `console.log('OK live')`.

- [ ] **Step 1: Add the steps** (wrapped in `if (manifest.routes) {…} else console.log('skipped live meet: the site has no routes')`; `const pair = routePair(); check(pair, 'routes.json has a pair for the meeting point')`; `const [la, lo] = pair.to`):
  1. `live meet: an old server hides it`: on `A.page` install `route('**/g/*', …)` that fetches the real reply and fulfils it with the `meet` key deleted; `goto(`${SITE}/?pin=${la},${lo}&label=Gipfelbahn%20top#15/${la}/${lo}`)`; wait for `group-chip`; `waitForTimeout(1500)`; `check(await A.page.getByRole('button', {name: 'Meet here'}).count() === 0, 'no Meet here without the meet key')`; `unroute`; reload the same URL.
  2. `live meet: Anna sets it from a pin`: `getByRole('dialog', {name: 'Pin'})`; `getByRole('button', {name: 'Meet here'})` `waitFor({timeout: 20000})` and click; `getByRole('dialog', {name: 'Meet here'})`; `check` its input value is `Gipfelbahn top`; `inputsReadable(A.page, 'meet label')`; click `Set` (exact). `waitForFunction` that `window.__map.querySourceFeatures('meet').some(f => f.properties.label === 'Gipfelbahn top')`; chip text matches `/Meet|Meeting point/`.
  3. `live meet: Bence sees marker and banner`: first `B.c.setGeolocation({latitude: pair.from[0], longitude: pair.from[1], accuracy: 10})`; `B.page.getByTestId('meet-banner')` `waitFor({timeout: 30000})` and `check` its text contains `Anna set a meeting point: Gipfelbahn top`; marker feature present on `B.page`; screenshot `live-meet-bence.png`.
  4. `live meet: Bence routes there`: click `Route me there` inside the banner; `B.page.getByTestId('follow-bar').waitFor({timeout: 30000})`; banner gone (`count() === 0`).
  5. `live meet: Anna sees Bence's ETA`: open the group sheet on `A.page`; `waitForFunction` (timeout 60000) that the `li` containing `Bence` matches `/\d+ min/`; `check` the sheet text matches `/Everyone there in ~\d+ min/`; chip text matches `/Meet · \d+ min/`; screenshot `live-meet-anna.png`.
  6. `live meet: the flag opens the group sheet`: close the sheet, `jumpTo` the meet on `A.page`, project it, `touchscreen.tap(x + 14, y - 24)` (cloth of the flag, anchored bottom-left); `getByRole('dialog', {name: 'Group'}).waitFor()`.
  7. `live meet: Bence arrives`: `B.c.setGeolocation` to `pair.to`; `waitForFunction` (timeout 60000) that Bence's `li` on Anna's sheet contains `there ✓`.
  8. `live meet: Anna clears it`: click `Clear`; marker gone on `A.page` at once (`querySourceFeatures('meet').length === 0`) and on `B.page` within 30 s; the follow bar on `B.page` is still there if it has not already ended by arrival (do not assert it; assert only no page errors).
  The final existing `check(A.errors.length === 0 && B.errors.length === 0, …)` stays at the end.

- [ ] **Step 2: Run:** `cd frontend && node e2e/smoke.mjs --live` -> prints `OK live` and exits 0 (needs Playwright's Chromium and `python3`; if the environment cannot run it, report that and run `node --check e2e/smoke.mjs` instead). Screenshots in the temp `shots` folder show the flag, banner and chip on the 375 px phones: check them for overlap between banner, chips, toast and top bar.

- [ ] **Step 3: Commit** (`git add -p` for `smoke.mjs`)
```bash
git add frontend/e2e/smoke.mjs
git commit -m "test(e2e): two phones set, see, route to and clear a meeting point"
```

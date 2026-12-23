# "Your day is on the map", freshness, last experiments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Someone who added a day gets a push when it is on the map, and it opens the map at that day; the slope card says which winter it was last recorded in; the open experiments have figures.

**Architecture:** The day server notes uploads that are not on the map yet, and once per new map version looks for them in the public `descents.json`. A push carries no text (as today): the service worker asks the server what it was about. Freshness is worked out in the app from the descents of a segment.

**Tech Stack:** Python standard library and sqlite (day server), React, TypeScript, service worker.

**Spec:** docs/superpowers/specs/2026-12-22-safety-and-freshness-design.md (items 4 and 5), docs/superpowers/specs/2026-12-22-junction-segments-design.md (experiments)

## Global Constraints

- "After a build that holds a visitor's new day, a push to those who turned it on for their account. Opens the map at that day. Asked for after an upload, never on arrival."
- "Never a month or a day: visitors' days are public with their season only."
- `day/` must not import `tools/`. No new dependencies. No clock time of an upload is stored.
- A push carries no text. Logs never hold an endpoint, only an exception's type.
- Every user-facing string in hu and en in `frontend/src/i18n.tsx`. Colours from tokens only. Phones first (375 px).
- Phone data is never replaced (E6): no terrain model goes in, a segment's value stays inside the range its phones measured.

## Decisions made here

1. **The map itself says whether the day is on it:** the server looks for the upload's file names in the live `descents.json`, not at build times. It reads that file only when the version is new and an upload is waiting.
2. **One push per person and build:** one new day opens that day, several open the list of days.
3. **One browser has one push address** for both uses (owner news, own days); each use has its own switch on the server, and the browser's own subscription ends when both are off.
4. **At most 5 devices per person.** Addresses go with the account, on sign-out from that device, and when the push service says they are gone.
5. **A winter is named by the year it ends in** in the data (`season` 2027 is winter 2026/27). "Older than 3 winters": the current winter's year minus the last one is over 3. A new winter starts on 1 September.
6. A segment whose descents carry no season says nothing.

## Review Focus

- Turning one switch off must not silence the other on the same phone.
- 40 days added in one go: one push, not 40.
- A day hidden, deleted or taken off by the editor before the build: no push, and no waiting row for a deleted one.
- The link opened on a phone that is signed out, or for a day deleted since: a clear message, no blank page.
- An old service worker with the new server: it shows its general text, never nothing.

---

### Task 1: The day server

**Files:**
- Create: `day/daywatch.py`, `tests/test_day_daywatch.py`
- Modify: `day/store.py`, `day/server.py`, `day/nightly.py` or wherever `fetch_manifest` lives (reuse it for `descents.json`, with its own size limit of 40 MB), `docs/setup-day.md`
- Test: `tests/test_day_store.py`, `tests/test_day_server.py`

**Interfaces:**
- Tables: `day_push(endpoint text primary key, account text not null)`, `day_waiting(upload text primary key)`.
- Store: `add_day_push(account, endpoint)`, `remove_day_push(account, endpoint)`, `push_uses(account, endpoint) -> list[str]` (`"owner"`, `"day"`), `waiting_uploads() -> list[str]`, `day_landed(upload_ids) -> list[str]` (takes the rows off the waiting list, queues one note per device of each account concerned, returns the endpoints to push to). Note kinds: `day:<upload id>` for one, `days` for several.
- `class DayWatch(store, manifest, descents, push, clock)` with `tick() -> int` (pushes sent), never raises, its last seen version in `store` meta `day_watch`.
- HTTP: `GET /day/push/key` for every signed-in account; `POST` and `DELETE /day/push/day` with `{"endpoint"}`; `POST /day/push/uses` with `{"endpoint"}` answers `{"uses": ["owner", "day"]}`. `/day/push` stays owners only.

- [ ] **Step 1: Failing tests**: an upload waits; a new version whose descents name one of its parts (`day-<upload>-<n>.gpx`) gives one note and one push; 3 uploads of one account in one build give one `days`; a second tick with the same version reads nothing; no waiting upload: `descents.json` is not fetched; a deleted upload stops waiting; a failed fetch or a broken file changes nothing and is tried again; an account without a device: the row goes, nothing is sent; the address goes with the account's deletion and merge moves it to the kept account; the endpoint check and limiter as for owners; pruning former owners keeps `day_push`; `take_push` returns the new kinds; orphan notes are dropped only when neither table has the endpoint; 404 and 410 drop the address from both tables.
- [ ] **Step 2: Implement**; the timer job runs every 3rd tick beside `MapWatch`; update the store's module docstring (what is stored for whom).
- [ ] **Step 3: Full pytest; commit**

### Task 2: The app

**Files:**
- Modify: `frontend/src/day/push.ts`, `frontend/src/day/client.ts`, `frontend/src/components/DaySheet.tsx`, the account sheet (where sign-out is), `frontend/src/components/OwnerTools.tsx`, `frontend/src/components/SkiMap.tsx`, `frontend/public/push-sw.js`, `frontend/public/adatvedelem/index.html`, `frontend/src/i18n.tsx`
- Test: the tests beside them, and a test of `push-sw.js` where one exists

**Copy (hu / en):**
- `day.tell`: "Szólj, ha a térképen van" / "Tell me when it is on the map"
- `day.tellOn`: "Szólunk, amint a síelős napod a térképen van." / "We will tell you when your ski day is on the map."
- `day.tellDenied`: "Az értesítések ki vannak kapcsolva ehhez az oldalhoz. A böngésző beállításaiban engedélyezheted." / "Notifications are off for this site. You can allow them in the browser's settings."
- `day.tellInstall`: "iPhone-on előbb tedd a Főképernyőre: Megosztás, majd Főképernyőhöz adás." / "On an iPhone, add the site to the Home Screen first: Share, then Add to Home Screen."
- `day.tellFailed`: "Most nem sikerült bekapcsolni. Próbáld újra." / "Could not turn it on. Try again."
- account switch `account.tellDays`: "Értesítés, ha egy síelős napom a térképre kerül" / "Notify me when a ski day of mine is on the map"
- `day.linkGone`: "Ez a síelős nap már nincs meg." / "This ski day is no longer there."
- service worker: `day`: "siterkep.hu: a síelős napod a térképen van. Koppints a megnyitáshoz." / "siterkep.hu: your ski day is on the map. Tap to open it."; `days`: "siterkep.hu: a síelős napjaid a térképen vannak." / "siterkep.hu: your ski days are on the map."
- privacy page: what is kept (the push address of the device, only when turned on), why, and when it goes.

**Rules:**
- The offer is a secondary button on the "done" state of one day and at the end of a batch in which at least one day was added; it is not shown when the use is already on for this device, nor where push cannot work (except the iPhone text).
- The permission question comes only from that button or from the account switch.
- `?day=<id>` and `?days=1` are read once at the start and taken off the address like `?review=1`. `?day`: signed in, the day is shown as from the list and the map goes to it; signed out, the sign-in opens first, then the day; gone (404), the list opens with `day.linkGone`. `?days=1` opens the list.
- `pushOffOnSignOut` also removes the day use.

- [ ] **Step 1: Failing tests** for each rule and for the five Review Focus lines that concern the app. **Step 2: Implement. Step 3: vitest, tsc, `vite build`; commit**

### Task 3: Freshness on the slope card

**Files:**
- Create: `frontend/src/map/freshness.ts`, `frontend/src/map/freshness.test.ts`
- Modify: `frontend/src/components/SegmentSheet.tsx`, `frontend/src/components/SkiMap.tsx`, `frontend/src/i18n.tsx`, `docs/superpowers/specs/2026-12-22-safety-and-freshness-design.md` (status)

**Interfaces:** `lastWinter(ids: number[], stats: DescentStats[]): number | null`; `winterName(year: number): string` (2027 → `2026/27`, 2000 → `1999/00`); `isOld(year: number, now: Date): boolean`.

**Copy:** `seg.lastWinter`: "Utoljára felvéve: {winter} telén" / "Last recorded in winter {winter}"; `seg.lastWinterOld`: "Régi felvétel: azóta változhatott a pálya." / "Old recording: the slope may have changed since."

- [ ] **Step 1: Failing tests** (names, the 1 September border, 3 winters is not old and 4 is, no season, no descents, no month or day in the text). **Step 2: Implement** under the passes line, the old mark in `text-warn` with its own line. **Step 3: vitest, tsc; commit**

### Task 4: Experiments E6 and E11 (heights), E10 (centre lines), E12 and E13

**Files:**
- Create: `experiments/segments/e6_heights.py`, `e10_centre.py`, `e12_disagree.py`, `e13_seasons.py` (E11 is a weight inside E6's script)
- Modify: the experiments section of the junction-segments spec

Scripts only: nothing ships from this task. Each prints one table with the baseline in its first row.

- E11: per recording, the noise of its height (spread of second differences over 5 to 20 s windows) splits it into "barometer", "GPS only", "unclear"; the weights are 3, 1 and 1.7.
- E6: on every slope with two or more recordings, true profile plus an offset and a linear drift per recording, by weighted least squares with the drift pulled to 0. Score: leave one recording out, compare each segment's steepness with and without it (share moved under 2 points, as `check.py`), against `correct.py`; with equal weights and with E11's. A segment's value outside its phones' range is counted as a fault.
- E10: principal curve per segment against the skeleton line: length difference, share of points over 10 m from the densest track, change of length when one pass is left out.
- E12: places where E1, E2 and E9 (all in the folder) and the shipped cuts disagree, with one in five taken at random: how many per resort, a list for the Studio in the scratch folder, not in the repo.
- E13: blocks of winters with 6 or more passes on a segment: how many segments have two, how far their centre lines lie apart, which are over 15 m.
- E3 and E4 are not run: the spec asks for them only if E1, E2 and E9 all miss the target, and E9 did not.
- The final score is not run (no second person's answers).

- [ ] **Step 1: Write and run them on the test resorts. Step 2: Figures, a ruling and the command per experiment into the spec. Step 3: Full pytest; commit**

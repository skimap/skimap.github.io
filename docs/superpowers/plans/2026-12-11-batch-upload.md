# Batch Upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add your day accepts several GPX files at once and adds them one after another, with a line per file.

**Architecture:**
- The server only raises its daily caps.
- On the phone, a pure module checks and tracks a batch, with every outcome a pure function.
- A small module-level runner holds the running batch outside the sheet, so closing the sheet doesn't stop it.
- `DaySheet` shows a list when more than one file is picked. One file keeps today's preview flow.

**Tech Stack:** Python (day server, pytest), React 18 + TypeScript (vitest without jsdom, `renderToStaticMarkup`), Playwright smoke.

**Spec:** docs/superpowers/specs/2026-12-11-batch-upload-design.md

## Global Constraints

- **Daily limits:** `UPLOADS_PER_ACCOUNT = 100`, `UPLOADS_PER_IP = 150`. Each file counts as one attempt, as today.
- **At most 100 files per pick.** Past that, take the first 100 and show a line saying so.
- **One request at a time.**
  - On 503 `busy`, wait 5 s and send the same file again, at most 3 times. After that the file is "Failed".
  - On 429 `upload_limit`, stop. Every unsent file then reads "Daily limit reached, try tomorrow".
  - On 401, clear the token and ask to sign in. Adding carries on from the first unsent file once a token is
    back.
- **Running batch and the sheet.** Closing the sheet does not stop a running batch. Reopening the sheet shows it.
  No new pick is offered while a batch runs.
- **Copy:** every new string in `i18n.tsx` in both en and hu. Left-out reasons reuse the existing
  `day.reject.*` strings.
- **UI:** phone first (375–390 px), built from the existing parts (`ListGroup`, `ListRow`, `Button`). No new npm
  packages.
- **Commits** end with the two attribution lines the session gives. Files are staged by explicit path.

## Review Focus

1. **Batch of one.** Picking exactly one file must behave exactly as today, with the preview and the day's
   numbers. (Task 2)
2. **Mixed batch.** Files that aren't GPX, are too large or have no skiing sit in the same pick as good files.
   They are listed as left out with their reason, and are never sent. (Task 1)
3. **Signed out mid-batch.** On 401 the list stays. After sign-in, "Add N days" sends only the unsent files and
   never re-sends an added one. (Task 1)
4. **Sheet closed mid-batch.** The batch keeps going, and reopening shows the current rows. (Task 2)
5. **Same file twice in one pick.** The second copy gets 409 `duplicate` from the server and reads "Already on the
   map". (Task 1)

---

### Task 1: Server caps and the batch module

**Files:**
- Modify: `day/store.py` (the two constants)
- Test: `tests/test_day_store.py`
- Create: `frontend/src/day/batch.ts`
- Test: `frontend/src/day/batch.test.ts`

**Interfaces:**
- Produces, in `frontend/src/day/batch.ts`:
  - `MAX_BATCH = 100`.
  - `type BatchStatus = 'ready' | 'left_out' | 'sending' | 'added' | 'duplicate' | 'failed' | 'limit'`.
  - `interface BatchItem { key: string; name: string; file: File | null; status: BatchStatus; code: RejectCode | null; summary: DaySummary | null; parts: number | null; tries: number }`.
    `file` is null once added or left out, so bytes are not kept.
  - `checkFile(file: File, resorts): Promise<BatchItem>`. It reuses DaySheet's read path: size check,
    `TextDecoder` fatal, `parseGpx`, `cleanDay`, `summarize`, `nearestResort`, and `afterRead` for reject codes.
    It returns `ready` or `left_out` with a code.
  - `nextToSend(items: BatchItem[]): number`. It returns the index of the first `ready` item, or -1.
  - `afterBatchUpload(items, i, r: DayResult<UploadOk>): {items: BatchItem[]; stop: 'limit' | 'sign_in' | null; retryInS: number | null}`.
    - ok gives `added` with `parts`.
    - 409 `duplicate` gives `duplicate`.
    - 429 `upload_limit` marks this item and every `ready` item `limit`, with stop `'limit'`.
    - 401 puts the item back to `ready`, with stop `'sign_in'`.
    - 503 `busy` with `tries < 3` puts it back to `ready`, increments `tries` and sets `retryInS` to 5.
    - Anything else, including offline, gives `failed`.
  - `retryItem(items, i)`. A `failed` item goes back to `ready` with `tries` 0.
  - `batchCounts(items): {added: number; duplicate: number; leftOut: number; failed: number; limit: number; ready: number}`.

- [ ] **Step 1: Write the failing tests.**
  - `tests/test_day_store.py::test_daily_limits_allow_a_season_batch`: 100 uploads by one account in a day are
    allowed, and the 101st gives 429 `upload_limit`. Use the existing helpers that give distinct days.
  - `batch.test.ts` cases, one per `afterBatchUpload` branch above:
    - a mixed list keeps `left_out` items unsent and gives `nextToSend` -1 when only those remain;
    - 401 then a later ok never touches an `added` item;
    - 503 three times ends in `failed`;
    - 429 marks every remaining `ready` item `limit`;
    - `batchCounts` sums to the length.
  - Build `checkFile` tests from the GPX fixtures the existing `clean.test.ts` and `gpx.test.ts` use: a good day,
    a non-GPX text and a file over `MAX_BYTES`.
- [ ] **Step 2: Run the tests and watch them fail.** Run `python -m pytest tests/test_day_store.py -q -k limit`
  and `cd frontend && npx vitest run src/day/batch.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Set the constants to 100 and 150, and write `batch.ts` as above. Move the shared
  read path out of `DaySheet.onFile` into `checkFile`, and keep `DaySheet` calling it for the single-file case.
- [ ] **Step 4: Run the tests and watch them pass.** Run the same commands, then the full
  `python -m pytest tests/test_day_*.py -q`, `npx vitest run` and `npx tsc --noEmit -p .`.
- [ ] **Step 5: Commit**, staging files by explicit path.

### Task 2: The batch in the sheet

**Files:**
- Create: `frontend/src/day/batchRun.ts`. A module-level runner with `subscribe`/`getSnapshot` for
  `useSyncExternalStore`, `start(files, resorts, token)`, `resume(token)`, `retry(i, token)` and `clear()`. It
  sends one item at a time with `upload`, applies `afterBatchUpload`, sleeps `retryInS`, and stops on `stop`.
- Modify: `frontend/src/components/DaySheet.tsx`.
  - The input gets `multiple`.
  - One file goes to today's flow.
  - Two or more files go to `batchRun.start`.
  - While a snapshot exists, the body shows `BatchList` in place of the pick or preview, and the footer shows
    the button.
- Create: `frontend/src/components/BatchList.tsx`.
  - One `ListRow` per item: the title is the date and resort from `summary`, or the file name when left out.
  - The value is the status text: "Ready", "Adding…", "Added", "Already on the map", "Left out: <reason>",
    "Failed" with a Try again button, or "Daily limit reached, try tomorrow".
  - A line above the list reads "Only the first 100 files are taken" when the pick was cut.
  - A summary line at the end reads "N added, M already on the map, K left out".
- Modify: `frontend/src/i18n.tsx` (en and hu for every new string) and the `DayFooter` button.
  - While items are `ready` and nothing is sending, the button reads "Add N days".
  - While sending, it reads "Adding n of N" and is disabled.
  - When done, it reads "Add more", which clears the batch and opens the picker.
  - When stopped on `sign_in`, it reads "Sign in to go on".
- Modify: `frontend/e2e/smoke.mjs`, day scenario. Pick 3 files: two good GPX fixtures, one of them twice (the
  fake day server answers 409 `duplicate` for a repeated body), and one non-GPX. Check the rows end as Added,
  Already on the map and Left out. Close the sheet mid-batch and reopen it to check the rows are still there.
- Test: `frontend/src/components/BatchList.test.tsx` (`renderToStaticMarkup` for each status, the cut line and
  the summary line) and `frontend/src/day/batchRun.test.ts` (with a fake `upload` and a fake sleep: the order,
  the stop on sign-in, resume, and a snapshot that survives a re-subscribe).

- [ ] **Step 1: Write the failing tests** for `batchRun` and `BatchList` as listed above, including "one file
  still opens the preview": a static render of `DaySheet`'s body with a single preview view is unchanged.
- [ ] **Step 2: Run them and watch them fail.** Run `cd frontend && npx vitest run src/day/batchRun.test.ts src/components/BatchList.test.tsx`.
  Expected: FAIL.
- [ ] **Step 3: Implement** the runner, list, sheet wiring, strings and smoke steps.
- [ ] **Step 4: Verify.** Run `npx vitest run`, `npx tsc --noEmit -p .`, and
  `node e2e/smoke.mjs --site /tmp/claude-0/s/548310603789/scratchpad/site-net --only day`, then
  `rm -rf /tmp/skimap-e2e-*`. Expected: all pass, and the smoke prints `OK add your day`.
- [ ] **Step 5: Commit**, staging files by explicit path.

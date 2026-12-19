# Studio plan: progress ledger and rulings (copy of the working ledger; the working folder is deleted after the final review)

# Studio preflight rulings (binding; they amend the plan). Each task applies the ones naming it.
Full findings with plan line numbers: preflight.md (same folder), "Findings needing a ruling" R1–R19.

- R1 (T4, T5; day/gpx.py): add a lenient point reader for archive files (lat/lon/ele, <time> optional, document order, no sort/dedupe). Archive import uses it for resort, bbox, points, track_points and edit indices; parse_gpx stays for visitor uploads. pieces_to_gpx writes <time> only when present. Archive date: from the file name as the renderer does, else NULL. An untimed file imports with a resort and CAN be trimmed/cut (indices, not times). Review Focus 3 now reads: an untimed archive file imports with a resort guess, can be trimmed and cut, and an unedited one exports byte for byte; only a file with no readable points says it cannot be trimmed.
- R2 (T5, T6): export key order is priority, parts, archive, decisions, imported. parse_export returns priority; run() always writes PRIORITY_FILE (from the live or the cached export) via the existing clean_priority. Keep PRIORITY_FILE, PRIORITY_MAX, AREA_RE, clean_priority; move the seven priority tests in tests/test_fetch_day.py onto run(). tests/test_day_store.py::test_export_carries_the_priority must keep passing (update its expected keys).
- R3 (T5, T6, T7, T8): existing tests the plan breaks are rewritten to equivalents, never deleted without one: test_day_store export-equality tests (add the new keys), test_fetch_day fetch/main tests (move to run/write_tracks/main equivalents, same id/value validation), the build_surface fake in tests/test_build_tiles.py and the break_features fake in tests/test_build_surface.py (take **kw). List them in the commit.
- R4 (T6): write_tracks writes to a temp dir beside build/gpx and swaps only when complete. Any exception after data was obtained (live or cache) exits 1. Quiet exits only for "not configured" (as today) and "live fetch failed -> cache used". A failed write never leaves build/gpx empty or partial.
- R5 (T4, T5): an edited visitor part is still ONE file day-<u>-<n>.gpx; a cut makes its pieces separate <trkseg> blocks in that file (the renderer reads each trkseg as its own piece, ski_renderer/src/main.rs:295-302). No day-<u>-<n>-<k> ids. Archive edits likewise: one file per archive track, pieces as trksegs. hidden_files() is then unchanged.
- R6 (T6, T8, T10, T11): fetch_day's run() records when the export was obtained (`exported`, epoch seconds; for a cached export the cached export's own time) into a small build file the surface step passes into studio.json as `exported`. The studio's "pending" (isPending, segmentTodo) compares edit time against studio.json `exported`, not the manifest `built`.
- R7 (T5, T15): byte-identical files are deduplicated only outside tracks/raw/all; every raw/all file imports (its sha index is not unique for that state), so the first post-import build draws the same 146 files.
- R8 (T6): merge.py skips GPX names starting with "day-" when building map_data.json, so moving the day step does not change the resort list or the offline index.
- R9 (T1): shared constants and regexes (SEGMENT_TARGET, TRACK_TARGET, AREA_ID, PRIORITY_MAX) move to new day/consts.py in T1 and are re-exported from day.store; the mixins import from day.consts / day.errors only.
- R10 (T12, server side where needed): studio report actions per kind — visitor day: hide | restore | official | dismiss; archive track: hide | restore | dismiss; recorded run: restore | official; slope section: "Keep as is" = restore. A test per kind; no 400 from any offered button.
- R11 (T3): day `accept` logs keys ("parts","open") and sets hidden=0 as admin_track official does; day/archive `bin` logs ("state","was","open") and resolves that track's open track/descent reports (Undo reopens them).
- R12 (T1): log_note(account, action, kind, target, before=None, after=None, role=None).
- R13 (T10–T14): every studio i18n key appears as a quoted literal in a lookup table (like actionProblem); never build keys from values. i18n.test.ts stays unchanged and green.
- R14 (T2, T8): resort-guess sampling uses evenly spaced indices (linspace-style, endpoints included); the hide share is compared with a 1e-9 epsilon (share >= 0.5 - 1e-9).
- R15 (T12): cutEdits/trimEdits clamp cuts to keep, merge overlapping or adjacent cuts, and drop cuts outside a new keep; trackTools.test.ts covers each. StudioMap.tsx is in T12's files (removed points drawn red; T11's focus prop gains `removed`).
- R16 (T6, T15): T6 prints `day export: <n> parts, <m> archive files (live|cached|repository)`; docs: new setup-day section is 11 (10 exists); after the import add `git sparse-checkout set live day`; the step-2 check greps only names that exist in each file.
- R17: REJECTED — commit trailers stay exactly "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" and the Claude-Session line, per this session's attribution instruction.
- R18 (T3, docs): keep plan Rulings 1, 4 and 7. Global constraint now reads: originals are never modified or removed except by the owner emptying the bin, or by visitors deleting their own uploads or account (their privacy right).
- R19 (T1): POST /day/admin/priority writes log_note(account, "priority", "build", "", after=<list>) (not undoable); strings studio.act.priority come with T14's Recent changes.
- CACHE OVERRIDE (T6, T15; replaces plan Ruling 9): no bucket cache. fetch_day.run(url, token, cache_path, ...) reads/writes a plain gzip file at a path (default build/day-export-cache.json.gz). tiles.yml restores it with actions/cache/restore (key day-export-${{ github.run_id }}, restore-keys day-export-) and decrypts with `openssl enc -d -aes-256-cbc -pbkdf2 -pass env:DAY_EXPORT_TOKEN`; after a LIVE success it encrypts the same way and saves with actions/cache/save. No upload_r2 changes, no R2_* secrets in the day step. Fallback order unchanged: live -> cached -> repository raw/all (only while the import has not run, or nothing was ever cached) -> exit 1. A truncated stream counts as a failed fetch. Docs say the last good export is kept, encrypted, in the workflow's cache.

# SDD ledger — plan: docs/superpowers/plans/2026-12-19-studio.md
Spec: docs/superpowers/specs/2026-12-19-studio-design.md
Ruling: execution economised per owner — sonnet implementers/reviewers, haiku for small re-reviews, opus final review — cost if wrong: a subtler bug slips past a task review, caught at the final review
Ruling: plan ruling 9 (export cached in the public bucket) replaced — the export holds visitor GPX; the last good export is cached with actions/cache in tiles.yml, encrypted with openssl (aes-256-cbc, pbkdf2) using the existing DAY_EXPORT_TOKEN secret, so no new secret and nothing private in a public place (repo is public; caches are restorable by future fork-PR workflows, hence the encryption) — cost if wrong: a rotated token makes the old cache unreadable, so the build falls back per the order or fails before publishing (never publishes an empty archive)
Ruling: removing tracks/ from the repository is not executed; it waits for the owner's explicit approval after the import — cost if wrong: none (repo keeps a read-only copy)
Pre-flight: scan in preflight.md (19 findings); rulings R1–R19 + cache override in rulings.md — each implementer reads both for its task
Ruling: preflight R1–R16, R18, R19 adopted as written in rulings.md (spec is binding: resort guess must work for untimed archive files; priority export must survive; never publish an empty or partial archive) — cost if wrong: extra code in T4–T6 the owner did not ask for
Ruling: R5 — a cut day stays one file per stored part with pieces as trksegs (renderer reads each trkseg as a piece) instead of new day-<u>-<n>-<k> ids — cost if wrong: a cut's pieces share one descent-id namespace; reports stay part-level
Ruling: R17 rejected — trailers follow this session's attribution instruction (Opus 5.5) — cost if wrong: none
Task 1: dispatched (BASE 1cbbe5e)
Task 1: DONE_WITH_CONCERNS (d365b95) — undoable is inferred from action/kind (no marker column); concerns passed to review
Task 1: review — spec ✅, quality Approved, 0 Critical/Important
Task 1: minor (deferred): log/undo routes — isdigit accepts "²" and huge ids → 500 not 400 (owner-only)
Task 1: minor (deferred): role_of(account) or "owner" attributes unknown accounts to owner in _act/log_note
Task 1: minor (deferred): priority route set_priority and log_note in separate transactions
Task 1: minor (deferred): no HTTP tests for editor on POST priority/build; no changed_since for segment/archive; no already_undone over HTTP
Task 1: minor (deferred): undo of a segment action can reopen reports resolved before the action; docstring wrap; import order
Ruling: undoability is inferred, so T3 (first task adding log_note on track kinds via empty_bin) adds a guard that rows written by log_note are never undoable, with a test — cost if wrong: an Undo could write fields back from a note row
Task 1: complete (commits 1cbbe5e..d365b95, review clean)
Task 2: dispatched (BASE d365b95)
Task 2: review — spec ✅, quality Approved
Task 2: minor (deferred): ±0.1° lon prefilter narrower than 5 km above ~63°N (brief-mandated box); no antimeridian wrap; day_resorts.py non-string name / missing source file not handled
Task 2: complete (commits d365b95..5faf692, review clean)
Task 3: dispatched (BASE 5faf692)
Interrupt (owner): PR #28 merged; tiles CI failed on test_committed_file_matches_the_ski_areas (Python 3.11 sum() rounding) — fixed 86112a0 with math.fsum + test RED on 3.11; owner UX ask — Show on a track row fades the wash/contours (42c12f4, smoke checks 0.15/1); merged main; both need a new PR into main
Task 3: resumed after usage limit (BASE 5faf692; tree clean at resume)
Task 3: DONE_WITH_CONCERNS (54d0c09) — log.note column for the guard; R18 broadened to owner's own deletes; concerns to review
Task 3: review — spec ❌ (binned days stay on live map), Needs fixes; reviewer's empty_bin path finding re-graded: archive orig is "a-"+token per plan T5, so removal is right — kept as a defence check; controller found archive report/hidden name mapped to orig against plan Ruling 3 (Important)
Ruling: R18 broadening accepted — any owner/editor delete (own uploads and own account included) goes to the bin; only visitors' own deletes are real — keeps "originals only leave via the owner emptying the bin" — cost if wrong: a staff member's own data persists until the bin is emptied
Task 3: fix round 1/5 — task-3-fix-1.md (live hidden list covers the bin; archive reports by id; safe orig removal; empty_bin log in one transaction; backfill survives a corrupt part)
Task 3: minor (deferred): Undo of an earlier accept on a binned track passes changed_since; repeat staff delete returns 409 in_bin; pre-migration note rows get note=0
Task 3: fix round 1 re-review — items 1,3,4,5 addressed; item 2 open: ROW_SQL hidden flag joins hidden_tracks on t.orig (day/tracks.py:32); round 2 dispatched
Task 3: fix round 2/5 (d0b764b) — ROW_SQL hidden flag matches hidden_tracks on t.id; test asserts row hidden after hide/restore (RED→GREEN)
Ruling: round-2 re-review done by the controller reading the whole 3-line diff (one SQL token + test assertions) instead of a dispatched reviewer — cost if wrong: a missed regression in a 3-line change, caught at the final review
Task 3: complete (commits a62aabe..d0b764b, 2 fix rounds, review clean)
Task 4: dispatched (BASE d0b764b)
Task 4: DONE_WITH_CONCERNS (640eff2) — export part keeps points=first piece + pieces when cut; server/fetch_day tests not watched RED; archive track_points stub until T5
Task 4: review — spec ✅, quality Approved; post-code server/fetch_day tests judged to fail without the code
Task 4: minor (deferred): edited export parses parts under the lock (fine at batch 50); int(t) truncates vs fetch_day rounding
Ruling: Task 4's two test gaps (503 busy on an archive track; export pagination with EXPORT_BATCH=1 over two edited days) are carried into Task 5, which makes archive points real — cost if wrong: none
Task 4: complete (commits d0b764b..640eff2, review clean)
Task 5: dispatched (BASE 640eff2)
Task 5: DONE_WITH_CONCERNS (cd40e39) — test tree gained an unreadable raw/all/U.gpx (R1 makes untimed readable); CLI passes load_resorts(); raw/all dedupe by path+sha
Ruling: archive date — file name first (renderer rule), else the first point's time when the file has times, else NULL (R1 said name else NULL; a timed file's own date is strictly better for sorting) — cost if wrong: none (date only sorts the studio)
Task 5: review — Approved, 0 Critical/Important
Task 5: minor (deferred): date_from_name accepts <8 digits ("run 202011" -> 2020-01-01); temp original left on a failed write; ids not NFC-normalised; snapshot condition obscure; stray blank line
Task 5: minor (deferred, raise at final review): _export_archive skips a track whose original is missing/corrupt with only a log warning — the build then silently draws less
Task 5: complete (commits 640eff2..cd40e39, review clean)
Task 6: dispatched (BASE cd40e39) with the cache override
Task 6: DONE_WITH_CONCERNS (46de2ec) — R6 file build/day-exported.json; zero tracks exits 1; encrypted cache build/day-export-cache.enc; source=live|cached|none to GITHUB_OUTPUT
Task 6: review (opus) — spec ✅, Needs fixes: Important — degraded imported export (empty/collapsed archive) accepted and overwrites cache
Ruling: the resort list now comes from build/gpx (hidden archive files excluded on live nights) — accepted: a resort whose only tracks are hidden should not get offline/sun data; Task 15 docs mention it — cost if wrong: such a resort loses offline/sun data until a track is restored
Task 6: minor (deferred): mixed path anchoring (EXPORTED_FILE/PRIORITY_FILE repo-anchored vs relative OUT_DIR/DECISIONS/CACHE_PATH); token rotation drops the cache — note in Task 15 docs
Task 6: fix round 1/5 — task-6-fix-1.md (degraded-export guard; plaintext removal; Unicode control chars; NoArchive wording)
Task 6: fix round 1 — 786609b (degraded-export guard, plaintext removal step, C*/Zl/Zp names, NoArchive wording); existing empty-export test changed to not-imported
Task 6: re-review (sonnet) of 786609b — Clean; minors: refusal detected by 'archive' in str(e) (fragile), half-threshold counts unusable cached items, imported 'no tracks to draw' path untested via cache, unused fixtures
Task 6: controller finding (Important): tests/test_fetch_day.py imports yaml; tiles.yml CI installs only requirements*.txt (no PyYAML) → tile build's test step would fail
Task 6: fix round 2/5 — drop yaml from the test; replace string-match refusal with a dedicated exception
Ruling (T7, preflight row 7a): decide() on an existing id REPLACES the verdict (accept, hide, run, signed, grade: omitted → false/null); shape, resort, seg, version keep their stored values when omitted on an update and are required (shape) on a create — the TS decideBody always sends the full verdict; the section's identity should not be lost by a verdict-only edit — cost if wrong: a client that sends partial verdicts clears fields
Ruling (T7, preflight row 7b): `signed` without `run` → 400 bad_decision (the build only applies signed with a run) — cost if wrong: the studio must send run with signed; T13 tools already do
Ruling (T7, preflight row 7c): undo of a creation restores {active: False, rest None/False}; _write_decision leaves the stored shape (not null column) untouched when the restored shape is None — cost if wrong: none visible (inactive rows are not exported)
Task 6: re-review (haiku) of 85cdeae — Clean; minor (deferred): workflow test's `if: always()` check is a substring over the block (a comment would pass)
Task 6: minor (deferred): half-threshold counts unusable cached archive items; imported 'no tracks to draw' via cached export untested
Task 6: complete (commits cd40e39..85cdeae, 2 fix rounds, review clean)
Task 7: BASE 0ea9286 (after merging origin/main PR #29)
Task 7: review (sonnet) — spec ✅, Needs fixes: Important — huge integer coordinate → OverflowError 500
Task 7: fix round 1/5 — task-7-fix-1.md (OverflowError, early cap, _text to consts (R9), test gaps)
Task 7: fix round 1 — 8c4fc1c (bounds compare before isfinite, early cap, clean_text → day/consts.py; only 10**400 was RED)
Task 7: re-review (haiku) of 8c4fc1c — Clean; minor (deferred): no positive test at exactly 2,000 positions
Task 7: minor (deferred): ring closure compares only [:2] (altitude kept as given)
Task 7: complete (commits 0ea9286..8c4fc1c, 1 fix round, review clean)
Note (outside the plan): owner UX request — shown track drawn on top: ba9fe0e (highlight-casing/highlight-piste layers above tracks + surface; smoke `--only dayshow` passes). Kaprun "a descent is on screen" smoke check: 3 fails / 6 day runs today (all under concurrent load), HEAD passed whole day suite once with diagnostics; old code passed once → flaky, not deterministic; stays on the deferred list (consider a longer waitDescentPoint)
Task 8: BASE ba9fe0e
Task 8: review (opus) — spec ✅, Needs fixes: Important — invalid segment geometry can raise GEOSException in overlap() and fail the surface stage
Ruling (T8): implementer's calls adopted (reviewer concurs): accepted needs accept=True & IoU≥0.8; lost hide reports best share; corrupt decisions.json raises into the optional-surface path; unmatched decisions recorded lost
Ruling (T8): tie-break loser reports "lost" (seg None, score its IoU) — the studio must not show an unapplied decision as applied — cost if wrong: the editor sees a lost decision that partly matched
Task 8: minor (deferred → final report): hidden segments still painted in the wash/contours; studio.json ≈8–9 MB raw / ≈1.6 MB gzipped for 9,166 segments (studio is laptop-only); verdict recompute uses avg rounded to 1 dp; bbox-centre projection
Task 8: fix round 1/5 — task-8-fix-1.md
Task 8: fix round 1 — b885e3b (make_valid + per-candidate GEOSException guard; simplify guard; tie-break loser lost). Bow-tie test is a guard only (did not raise pre-fix); RED via monkeypatched raise
Task 8: re-review (opus, resumed) of b885e3b — Clean; real invalid segment 0e99e43ca3-26 + constructed raising polygons verified at HEAD
Task 8: minor (deferred): merge_status compares score only — a tie-break loser in area A (lost, 0.82) can override its own applied 0.81 in area B; fix = prefer applied/drift over lost before score
Task 8: complete (commits ba9fe0e..b885e3b, 1 fix round, review clean)
Task 9: BASE b885e3b
Tiles run 50507270334 (after PR #29 merge): success 16:59Z
Task 9: commit amended to 09bca1f (trailer corrected to the required Opus 5.5 line)
Task 9: review (sonnet) — spec ✅, Needs fixes: Important — segment-grade fill (0.82) not faded with the wash while a track is shown
Task 9: test count +4 vs +2 in diff — implementer's baseline came from a stash; not a source issue
Task 9: fix round 1/5 — add segment-grade to surfacePaint (fill-opacity 0.25 while shown, 0.82 otherwise) + minzoom 14 like the wash
Task 9: fix round 1 — 4586aa2; controller re-review (8-line diff): surfacePaint gains segment-grade 0.25/0.82, layer uses it, minzoom 14; MapView setter loops surfacePaint with getLayer guard — Clean
Task 9: complete (commits b885e3b..4586aa2, 1 fix round, review clean)
Task 10: BASE 4586aa2
Ruling (T10, R6): StudioData gains `exported: number | null` (from studio.json); StudioApp passes new Date(exported*1000).toISOString() as segmentTodo's builtIso, falling back to the manifest `built` only when exported is null — segmentTodo's signature stays as the brief says — cost if wrong: drift items shown/hidden around the export time
Task 10: review (sonnet) — spec ✅, Needs fixes: Important — 401/403 from studioResorts/Decisions/Reports leaves the user on "failed" with a dead token
Ruling (T10): lost/drift decisions with status seg null are listed as to-do items keyed by decision id (reviewer adopts) — T11 must open such items by `decision`, not `seg` — cost if wrong: an extra to-do row
Task 10: minor (deferred): two drifted decisions on one seg overwrite in segTodo (last wins); null seg sorts first in the drift group; empty first <th> has no accessible name; denylist misses "/studio" without slash (Pages redirects)
Task 10: fix round 1/5 — 401/403 from any studio call → signed_out (token cleared); table overflow-x-auto; h-dvh
Task 10: fix round 1 — d70fd00; controller re-review: loadAll maps 401/403 from any studio call to signed_out; the session effect (StudioApp.tsx:134) clears the token on signed_out; overflow-x-auto; h-dvh — Clean
Task 10: complete (commits 4586aa2..d70fd00, 1 fix round, review clean)
Task 11: BASE d70fd00
Ruling (T11, owner request "a shown track surfaces above everything"): studio-preview, studio-hidden, studio-edited and studio-focus are added above every buildStyle layer (no beforeId), studio-focus last, so the selected track or section is never under other tracks, the wash or the segment veil — cost if wrong: focus covers labels
Ruling (T11, preflight race): the container fetches preview points only for pending rows in state map that are edited or have no published descent (new since the build); accept/meta-only rows keep their published line, no duplicate — previewLines itself stays as the brief — cost if wrong: an accepted-only row shows no accent line
Ruling (T11, R6): isPending/hiddenDescentsFor get the studio.json exported ISO (T10 ruling), manifest built only as fallback
Ruling (T11, R15 prep): StudioMap `focus` is a FeatureCollection | null (LineString/Polygon features); T12 adds a `removed` property and its red paint
Ruling (T11, T10 null-seg): a to-do item with seg null opens by its decision: focus the DecisionRow's own shape
Ruling (T11, R1): an unsorted file with no points (pieces []) draws nothing and does not refit; no new string
Task 11: review (sonnet) — spec ✅, Needs fixes: Important — stats-loading fallback fires up to 50 fetches; duplicated in-flight fetches; hide uncapped vs preview capped (51st edited track vanishes)
Task 11: minor (deferred): report and section labels are raw ids (no strings in the brief) — raise at final review; duplicate React keys if two reports share kind+target
Task 11: fix round 1/5 — task-11-fix-1.md
Task 11: fix round 1 — 1214669 (component-side changes untested; preview.ts rule tested RED→GREEN)
Task 11: re-review (sonnet, resumed) of 1214669 — Clean; minor (deferred): a failed preview fetch is cached as null until remount (no retry); batch Promise.all delays all preview lines on one slow track and briefly leaves a stale row's line hidden
Task 11: complete (commits d70fd00..1214669, 1 fix round, review clean)
Task 12: BASE 1214669
Ruling (T12, R10): report actions per kind — visitor day: hide | restore | official | dismiss; archive track: hide | restore | dismiss; recorded run (descent): restore | official; slope section handled in T13. Labels reuse the owner sheet's existing keys (ReportsSheet.tsx) for the same actions; one test per kind; no button the server would refuse
Ruling (T12, R15): cutEdits/trimEdits clamp cuts to keep, merge overlapping/adjacent cuts, drop cuts outside a new keep, so every body passes day/edits.py normalize_edits; StudioMap.tsx joins T12's files: focus features carry `removed: true` for removed points/stretches, painted red
Task 12: implementer DONE_WITH_CONCERNS — 74eaccc (vitest 1676/1 skipped, tsc clean); NOT reviewed, NOT pushed (owner near usage limit). Next: review-package 1214669..74eaccc, sonnet review
Task 12: pushed unreviewed at the owner's go-ahead (4% usage left) — review it FIRST next session (BASE 1214669..74eaccc). Account linking spec: docs/superpowers/specs/2026-12-19-account-linking-design.md
Task 12: complete (commits 1214669..74eaccc, review clean; sonnet, 0 Critical/Important)
Task 12: deferred minors — cut handles start equal so a first "Cut out this stretch" press cuts one unshown point (disable when cutFrom===cutTo); details panel stays on a row that left the resort after a resort change; change() leaves busy if run() ever throws; TrackPanel test-only `t` prop, duplicate ./api import in trackTools.test.ts
Hotfix (owner): tiles.yml Lifts/Runs after Resort list (489fa3a, owner's own commit on main); regression test cd767bf
Task 13: Ruling — run colour select maps blue/red/black → signed 0/1/2 and "none" → null; grade select "As measured" → null, blue/red/black → 0/1/2 (day/decisions.py LEVELS); run name is trimmed, empty → null, and the colour select is disabled and sent as null while the name is empty (signed without run → 400, T7 ruling) — cost if wrong: a colour can't be set without naming the run
Task 13: BASE d1c896f
Task 13: implementer DONE_WITH_CONCERNS — 211a9b8 (vitest 1707/1, tsc clean)
Task 13: review (sonnet) Approved with 1 Important — undecided section shows "No marked run"; fix round 1 sent to implementer (FIX_BASE 211a9b8)
Task 13: minor (deferred): run name input lacks maxLength 80 (Save → 400 "That did not work"); mapShapes misses a decision made between the build's export and publish, or with version null (a `changed > built` fallback would cover it); a section the build hid keeps its grey fill after "Show again"/"Remove" until the next build; Save with an empty form and no decision creates an inactive row + log entry; no ResortView test for the decide flow, report dismiss or map selection outside the to-do
Task 14: Ruling — the log also holds account-linking rows (action "link" kind "passkey"|"google"; action "merge" kind "account"; role may be "visitor") and R19's "priority" rows: add studio.act.link "Sign-in method added" / "Bejelentkezési mód hozzáadva", studio.act.merge "Accounts joined" / "Fiókok összevonva", studio.act.priority "Map update order changed" / "Térképfrissítési sorrend módosítva", studio.role.visitor "Visitor" / "Látogató"; LogEntry.role widens to Role | 'visitor'; describeEntry shows no target for kinds account/passkey/google/build; an action missing from the literal table shows the raw action name — cost if wrong: four extra strings
Task 13: fix round 1/5 (1 addressed, 0 open — undecided state line; commits 211a9b8..93c28b8)
Task 13: complete (commits d1c896f..93c28b8, 0 open after round 1)
Task 13: minor (deferred): the run colour select's blank option reuses studio.seg.none and reads "No marked run" (should read e.g. "No colour")
Task 14: BASE 93c28b8; implementer DONE — 7ef0a55
Task 14: review (sonnet) Approved with 1 Important — Undo of a decide row leaves session.loaded.decisions stale (refreshCounts refetches resorts+reports only); fix round 1 queued until Task 15's implementer finishes (no parallel implementers)
Task 14: minor (deferred): after Undo the log reloads page 1 only (paged-in older entries vanish); emptyConfirm says "ski days" though the bin may hold archive tracks; a failed reload keeps the stale list
Task 15: BASE 7ef0a55; implementer DONE — 7c08317 (also touched docs/SETUP-TODO.md step 5)
Task 14: fix round 1/5 (1 addressed, 0 open — decisions refetched after Undo; commits 7c08317..2ac6597)
Task 14: complete (commits 93c28b8..7ef0a55 + 2ac6597, 0 open after round 1)
Task 14: minor (deferred): reloadLive drops all three results if one call fails; reloadLive ignores 401/403 (loadAll signs out on them); no test of the setSession merge; mid-file import in StudioApp.test.tsx
Task 15: review (haiku) Needs fixes — 1 Important: docs name the button 'Rebuild the map now' (real: 'Update the map now', section 'Map update'); fix round 1 sent with build/gpx wording and originals/ check
Task 15: fix round 1/5 (1 addressed, 0 open — button label; commits 2ac6597..ca3fa62; scoped check by controller: grep shows "Map update"/"Update the map now" matching i18n en, build/gpx named, originals/ confirmed at day/store.py:128-129,353-354)
Task 15: complete (commits 7ef0a55..7c08317 + ca3fa62, 0 open)
Final review (opus): ready with fixes — 0 Critical, 2 Important (descent report opens nothing; section panel lacks segstats). Fix wave: I1, I2 + fix-first minors M1 (equal cut handles), M3 (raw-id report labels), M4 (/studio without slash). Ruling: the three fix-first minors join the wave — the reviewer named them blockers for the father's routine use; cost if wrong: one larger fix diff.
Final: minor (deferred): Cut ignores unsaved trim handles (preview draws both; reload resets trim handles)
Final: minor (deferred): studio.notEditable blames unreadable times; under R1 it shows only for an unreadable/too-large/missing original
Final: minor (deferred): a section the build hid stays grey after "Show again"/"Remove my decision" until the next build
Final: minor (deferred): binned ski days read "Ski day · {resort}" with no date; emptyConfirm says "ski days" when archive files are binned
Final: minor (deferred): export skips an archive track with a missing/corrupt original with only a log line (backup pull check flags it)
Final: minor (deferred): the shrink guard (>half the archive leaves in one day) refuses every later night until the Actions cache is cleared
Final: minor (deferred): a staff member's own deleted upload stays in "Your days" (binned; second delete -> 409 in_bin)
Final: minor (deferred): visitor link/merge log rows carry a clock time; store.py:7 docstring mentions staff only
Final: minor (deferred): run colour blank option reads "No marked run"; run name lacks maxLength 80
Final: Ruling: declined-to-judge items stand as built (every unmatched section is "low confidence"; Check un-hides all parts; no studio way back after a report-hide resolves; checked-day run report offers show/check only; section ids may change between builds) — all follow settled spec items; cost if wrong: the owner asks for changes after seeing real counts
Final: fixed I1 descent report opens its track; I2 published segstats in the section panel; M1 cut disabled on equal handles; M3 report labels; M4 /studio denylist — commit 00cae27, tests RED→GREEN, suite 1723 passed; scoped re-review (sonnet) Approved, also covering the map lift fix e35eaaf
Final: minor (deferred): showTrack keeps the previous panel until the new track loads; a failed segstats load has no hint (falls back silently)

---
## Account linking (2026-12-19), rulings and deferred minors
- Ruling: staff account survives a merge; 409 staff_account only when both are staff — owner case from the laptop — a staff account gains visitor uploads
- Ruling: add "Use a passkey you already have" (link/passkey/login) — a new passkey can never merge — one extra row
- Task 1: deferred minors — log_note commits inside the merge transaction (correct only while last); lookup→write races can 500 (survivor/merge, account_by_google/set_google, sign_in_methods on a just-deleted account); sign count advanced before a refused merge; fixtures imported from test_day_server instead of conftest
- Task 1: raise with owner — a stolen session can link its own login permanently (no unlink, no fresh sign-in required)
- Ruling (T2): passkey copy follows the existing sign-in sheet (en 'passkey' with what the person does; hu 'hozzáférési kulcs', not 'jelkulcs') — the plan's hu strings disagreed with the app's — one string pass
- Task 2: deferred minors — setLinking(false) not in finally; section unmounts/remounts after a link (vanishes if the me reload fails); linkGoogle repeats the failure mapping and a 401 shows "Couldn't link" instead of signing out; 'unsupported' shows the generic message; -mt-3 hint hack
- Final: minor (deferred): section unmounts/remounts after a link; no message on a no-op link; every passkey has the same name (shared device picker hazard); Google row is GSI's "Continue with Google" with no "Link" label; HTTP test gaps (google_already_linked via route, Google no-op, owner-signed-in merge); log_note commits inside merge tx; lookup→write races 500
Task 12: complete (commits 1214669..74eaccc, review clean); deferred minors: equal cut handles cut an unshown point; details panel stays on a row that left the resort; change() busy if run() throws
- Task 3 (fresh sign-in, owner decision): complete 89f7642..d1c896f, review clean; minors: _fresh_account does two lookups; age math depends on expires never being extended (no created column)

---
## Deferred minors fixed (2026-12-19)
Implementer DONE_WITH_CONCERNS — a53ade4 (front end), b11fcbe (server/build); review (sonnet): all 10 ✅, 2 Important
Ruling: uploads_of hides binned uploads only for staff accounts; visitors keep seeing (and can delete) a day staff binned — their own data stays visible to them — cost if wrong: a visitor sees a day that is off the map
Ruling: shrink guard counts only the increase in off_map since the cached export (cached off_map, default 0 for old caches) — off-map tracks from long ago must not mask a degraded server — cost if wrong: a first deliberate clean-out after deploy still passes via the default 0
Fix round 1: I1 visitor binned days, I2 guard delta, + minors: showTrack also clears focus; bin date labelled "In the bin since {date}"
Fix round 1 — f811884; scoped re-review (haiku): 2,3,4 addressed; 1 flagged "not addressed" but its description (staff hide binned, visitors keep) is the ruling itself — controller read store.py uploads_of and confirmed; suites re-run by controller: pytest 1087 + 2 known, vitest 1729, tsc clean
Complete (commits 6e9100c..f811884)
Minor (deferred): the guard compares counts, so restoring some off-map tracks while losing as many originals can still mask a loss; the ::warning:: repeats nightly while served from cache; Cut/showTrack wiring has no DOM test

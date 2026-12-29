# Usernames Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** An optional name in Account that fills in the group's name field and labels ski days in the Studio.

**Architecture:** One nullable column on `accounts`; staff answers join it in as `person`. The app keeps the name of the signed-in account in one small store (`day/person.ts`) that Account writes and the group sheets read.

**Tech Stack:** Python standard library and SQLite (day server), React and TypeScript (app).

**Spec:** [2026-12-29-usernames-design.md](../specs/2026-12-29-usernames-design.md)

## Global Constraints

- 24 characters at most; every app text in Hungarian and English in `frontend/src/i18n.tsx`.
- The whole account id never leaves the server except to its owner; the export carries no person.
- Touch targets of at least 44 px at 375 px width.

## Review Focus

- A name of spaces or invisible characters: cleared or refused, never stored blank (task 1).
- Emoji joined with ZWJ: taken, as in groups (task 1).
- The name arrives after the person began to type in the group field: the typed text stays (task 3).
- An older server without `name` / `person`: no field, "Ski day" (tasks 2, 4).
- The uploader's account is deleted while an editor's log row about the day stays: plain "Ski day" (tasks 1, 4).

### Task 1: The server

**Files:** create `day/people.py`; modify `day/store.py` (column, mixin, merge), `day/tracks.py` (`ROW_SQL`, `_row_of`), `day/studio.py` (`log_entries`), `day/server.py` (`me`); test `tests/test_day_people.py`.

**Produces:** `clean_person(value) -> str | None`; `PeopleMixin.person_name(account) -> str | None`, `.set_person_name(account, value) -> str | None`, `._person_of(track_id) -> {"id", "name"} | None`; `person` on track rows, report items and log entries, `name` on log entries; `GET /day/me` `name`; `POST /day/me`.

- [ ] Tests: cleaning, set/clear, rows and bin, reports of a track and a descent, log, merge both ways, account deleted, export free of names, the HTTP route (200, 400, 401), an older database gets the column
- [ ] Implement, `python3 -m pytest -q tests/test_day_people.py tests/test_day_studio.py tests/test_day_store.py tests/test_day_server.py tests/test_day_link.py`, commit

### Task 2: Account

**Files:** create `frontend/src/day/person.ts`, `frontend/src/components/MyName.tsx` and tests; modify `day/client.ts`, `AccountSheet.tsx`, `i18n.tsx`.

**Produces:** `interface Person {id: string; name: string | null}`; `personLabel(p, t): string | null`; `notePersonName(token, name | undefined)`, `personNameOf(token): string | null | undefined`, `usePersonName(token, wanted): string | null`; `<MyName token/>`.

- [ ] Tests: label with and without a name; the store by token; the field saves, clears, shows a refusal, is absent for an older server
- [ ] Implement, run the new tests, commit

### Task 3: Groups

**Files:** modify `GroupSheet.tsx` (prop `suggested`), `useLive.ts` (last argument `suggested`), `SkiMap.tsx`; test `components/groupName.dom.test.tsx`.

- [ ] Tests: filled in, not over typed text, a resumed group keeps its own name
- [ ] Implement, run, commit

### Task 4: Studio and the owner's list

**Files:** modify `studio/api.ts`, `listModel.ts` (`trackName(row, t)`, search), `TrackList.tsx`, `PickCard.tsx`, `CleanDialog.tsx`, `ResortView.tsx`, `BinView.tsx`, `ChangesView.tsx`, `TrackPanel.tsx`, `components/ReportsSheet.tsx`, `i18n.tsx`; their tests.

- [ ] Tests: each place with a named person, one without a name, and with an older server
- [ ] Implement, run, commit

### Task 5: Privacy notice, checks, pull request

- [ ] `frontend/public/adatvedelem/index.html` in both languages, `account.idHint`
- [ ] The app against a local day server at 375 px: Account, group, Studio
- [ ] The checks of the handoff once, a review of the branch, push, pull request

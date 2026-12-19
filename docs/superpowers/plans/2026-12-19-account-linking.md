# Account linking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One account can be signed in to with a passkey (phone) and with Google (laptop); linking a login that already has its own account merges the two.

**Architecture:** The day server gets `/day/link/...` routes that reuse the passkey and Google sign-in checks but attach the proven login to the signed-in account, merging accounts in one sqlite transaction when the login already belongs to another. Each link route answers with a fresh session token for the account that survives, so the app always swaps its token. The Account sheet gets a "Sign-in methods" section.

**Tech Stack:** Python stdlib + sqlite (`day/`), pytest; React 18 + TS + Tailwind (`frontend/`), vitest.

**Spec:** `docs/superpowers/specs/2026-12-19-account-linking-design.md`

## Global Constraints

- Routes: `POST /day/link/passkey/{register|login}/{start|finish}` and `POST /day/link/google {credential}`. All need the bearer session (401 `sign_in` without one) and go through `server.auth_limiter.check(ip)` like sign-in.
- Google key stored on the account: `store._hmac(b"google:", sub)` (as `account_for_google`).
- Errors: 409 `google_already_linked` (the two accounts hold different Google ids); 409 `staff_account` (both accounts are in DAY_OWNERS/DAY_EDITORS per `store.role_of`); 409 `credential_exists` as in register.
- Merge moves uploads, credentials, push_subs, reports (`update or ignore`, then drop the leftovers), the google column; deletes the absorbed account's sessions and its account row. One transaction. Logged with `log_note(survivor, "merge", "account", absorbed)`.
- `GET /day/me` gains `"passkeys": <int>, "google": <bool>`.
- No unlink. The per-account upload cap may be exceeded after a merge.
- Copy: hu and en strings, sentence case, per docs/ux/rules.md; i18n keys are literals.
- Phones first (375–390 px).

## Rulings against the spec

- The spec refuses to merge a staff account. Ruling: when only one side is staff, keep the staff account (whichever side is signed in) and absorb the other; refuse 409 `staff_account` only when both are staff. Why: the owner's own case (staff passkey on the phone, a plain Google account on the laptop) would otherwise be refused from the laptop. Cost if wrong: a staff account gains a visitor's uploads, which it could delete.
- The spec's "Add a passkey" always creates a new credential, which can never belong to another account, so it could never merge. Ruling: also offer "Use a passkey you already have" (`/day/link/passkey/login/*`), which proves an existing passkey and merges its account. Cost if wrong: one extra row in the sheet.

## Review Focus

- A staff account (owner/editor id in the env file) must never be the one absorbed: its role hangs on its id. When only one side is staff, the staff account survives, whichever side was signed in.
- Linking a login that already belongs to the signed-in account changes nothing and still answers 200 with a token.
- After a merge the app's old token is dead (its sessions may be the ones deleted): the app must store the returned token before anything else reads it.
- A merge where the absorbed account and the survivor both reported the same target keeps exactly one report.
- A Google id already on another account and the survivor holding a different Google id: 409 `google_already_linked`, nothing changed.

---

### Task 1: Server: link routes, merge, sign-in methods

**Files:**
- Modify: `day/store.py` (new methods next to `account_for_google` / `delete_account`)
- Modify: `day/server.py` (`_route`, `_passkey`, `_google`; `/day/me`)
- Test: `tests/test_day_link.py` (new; reuse the harness and helpers of `tests/test_day_server.py` by importing them, and plain `DayStore` fixtures as in `tests/test_day_store.py`)

**Interfaces:**
- Produces (store, all `@locked`):
  - `merge_accounts(keep: str, gone: str) -> str` — merges `gone` into `keep` (`keep == gone` → no-op), returns `keep`. Raises `StoreError(409, "staff_account")` if `gone` is staff; `StoreError(409, "google_already_linked")` if both hold different google keys.
  - `survivor(a: str, b: str) -> tuple[str, str]` — `(keep, gone)`: the staff one is kept; if neither is, `a` is kept; if both are, `StoreError(409, "staff_account")`.
  - `account_by_google(sub: str) -> str | None` (lookup only, no create).
  - `set_google(account: str, sub: str) -> None` — 409 `google_already_linked` if the account holds a different key.
  - `sign_in_methods(account: str) -> dict` → `{"passkeys": int, "google": bool}`.
- Produces (HTTP): every link `finish` and `/day/link/google` answer `200 {"token": str, "merged": bool}`; the token is a new session of the surviving account. `start` answers as the sign-in `start` does.

- [ ] **Step 1: Write the failing store tests** in `tests/test_day_link.py`:
  - `test_merge_moves_uploads_credentials_push_and_reports`: after `merge_accounts(a, b)`, `uploads_of(a)` holds b's upload, `credential(b_cred)[0] == a`, b's push endpoint is a's, b's report is a's, `account_for_token(b_token) is None`, b's account row is gone, and the log has one `merge` row.
  - `test_merge_keeps_one_report_per_target`: a and b both reported `("descent", "x")` → one row left, account a.
  - `test_merge_moves_google`: b holds google key → after merge a holds it.
  - `test_merge_refuses_two_google_ids`: both hold different keys → 409 `google_already_linked`, both accounts unchanged.
  - `test_survivor_prefers_staff`: owner o, visitor v → `survivor(v, o) == (o, v)`; two staff → 409 `staff_account`; `merge_accounts(v, o)` → 409 `staff_account`.
  - `test_sign_in_methods`: `{"passkeys": 0, "google": False}` → after `add_credential` twice and `set_google` → `{"passkeys": 2, "google": True}`.
- [ ] **Step 2: Run** `python -m pytest -q tests/test_day_link.py` — Expected: FAIL (`AttributeError` on the new methods).
- [ ] **Step 3: Implement the store methods** in `day/store.py`. Merge order inside one `with self._db:` — clear gone's google before setting keep's (unique column); `update or ignore reports set account=keep where account=gone` then `delete from reports where account=gone`; uploads/credentials/push_subs `update ... set account=keep`; delete gone's sessions and account row; `log` row via the existing note helper.
- [ ] **Step 4: Run** the store tests — Expected: PASS.
- [ ] **Step 5: Write the failing HTTP tests** (same file):
  - `test_link_needs_a_session`: each link route without a bearer → 401 `sign_in`.
  - `test_link_new_passkey_adds_to_the_signed_in_account`: Google account G signed in → `/day/link/passkey/register/*` → 200, `merged: False`; logging in with that passkey reaches G; `/day/me` → `passkeys: 1, google: True`.
  - `test_link_existing_passkey_merges`: passkey account P (with an upload), Google account G signed in → `/day/link/passkey/login/*` with P's passkey → 200 `merged: True`; the returned token's `/day/me` id is G; P's upload is listed for G; P's old token → 401.
  - `test_link_google_sets_or_merges`: passkey account P signed in links Google sub S that no account has → 200 `merged: False`, P's `/day/me` has `google: True`. Then passkey account Q, signed in, links the same S → 200 `merged: True`; the token's `/day/me` id is Q (neither is staff, so the signed-in side is kept) with `google: True`; P's token → 401.
  - `test_link_keeps_the_staff_account`: owner account O (passkey, id in owners) and visitor account V (Google). Signed in as V, link O's passkey with `/day/link/passkey/login/*` → 200 `merged: True`; the token's `/day/me` is O with `owner: True` and `google: True`; V's token → 401.
  - `test_link_same_login_is_a_no_op`: signed in as P, link P's own passkey → 200 `merged: False`, P unchanged.
  - `test_link_is_rate_limited`: the auth limiter's 429 applies to `/day/link/google`.
- [ ] **Step 6: Run** — Expected: FAIL (404 on `/day/link/...`).
- [ ] **Step 7: Implement in `day/server.py`:** route `n == 4 and parts[:2] == ["link", "passkey"]` → `self._passkey(parts[2], parts[3], link=self._account())`; `parts == ["link", "google"]` → `self._google(link=self._account())`. In `_passkey` with `link`: the `start` is unchanged (challenge kinds stay `register`/`login`); register finish adds the credential to `link` (no new account); login finish takes the credential's account `other`. In `_google` with `link`: `other = store.account_by_google(sub)`; none → `set_google(link, sub)`. Then `keep, gone = store.survivor(link, other)` and `store.merge_accounts(keep, gone)` when `other` differs; answer `{"token": store.new_session(keep), "merged": other not in (None, link)}`. `/day/me` adds `**store.sign_in_methods(account)`.
- [ ] **Step 8: Run** `python -m pytest -q tests/test_day_link.py tests/test_day_server.py tests/test_day_store.py tests/test_day_auth.py` — Expected: PASS. Then the whole `python -m pytest -q` (2 known "Exec format error" failures only).
- [ ] **Step 9: Commit** `feat(day): link a passkey or Google to the signed-in account, merging accounts`.

### Task 2: App: Sign-in methods in the Account sheet

**Files:**
- Modify: `frontend/src/day/auth.ts` (`passkeyFlow` gains the link path)
- Modify: `frontend/src/day/client.ts` (`me` type)
- Modify: `frontend/src/components/AccountSheet.tsx`
- Modify: `frontend/src/i18n.tsx` (hu + en)
- Test: `frontend/src/day/auth.test.ts`, `frontend/src/components/AccountSheet.test.tsx` (create if missing)

**Interfaces:**
- Consumes: Task 1's routes and `{token, merged}` answer; `/day/me` → `{id, owner, editor?, passkeys?: number, google?: boolean}`.
- Produces: `linkPasskey(token: string, mode: 'register' | 'login'): Promise<LinkResult>`, `linkGoogle(token: string, credential: string): Promise<LinkResult>` with `type LinkResult = {ok: true; token: string; merged: boolean} | {ok: false; code: string}`.

- [ ] **Step 1: Write failing tests:**
  - auth.test.ts `linkPasskey posts to /day/link/passkey/<mode>/... with the bearer and returns the new token and merged`; `linkGoogle posts {credential} to /day/link/google with the bearer`; a 409 → `{ok: false, code: 'staff_account'}`.
  - AccountSheet test: with `me` → `{passkeys: 0, google: true}` the section shows "Add a passkey" and "Use a passkey you already have" and shows Google as linked (no Google button); with `{passkeys: 1, google: false}` it shows the Google button host; after a successful link `setToken` is called with the returned token before `me` is fetched again, and a `merged: true` answer shows the "accounts joined" note; a 409 `staff_account` shows its message.
- [ ] **Step 2: Run** `cd frontend && ./node_modules/.bin/vitest run src/day/auth.test.ts src/components/AccountSheet.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement.** `passkeyFlow(flow, link?: string)` picks `/day/link/passkey/${flow}` and sends `Authorization: Bearer <link>` when `link` is given (`post` takes an optional token). AccountSheet: a `ListGroup` labelled `account.methods` between the id group and the owner group, rows: passkey count (`account.passkeys` with n), "Add a passkey" (register), "Use a passkey you already have" (login, merges), Google row: linked → `account.googleLinked`; not linked → the Google button rendered with `loadGoogle(googleClientId(), c => linkGoogle(token, c), el, look)` (hidden when `googleClientId()` is ''). On success: `setToken(r.token)`, then reload `me`; `merged` → note `account.merged`. Errors show through the sheet's `ActionNote` with `account.linkFailed`, `account.staffAccount`, `account.googleTaken`; `cancelled` shows nothing. Buttons disabled while one link runs (`createGuard`).
- [ ] **Step 4: Strings** (en / hu), keys literal:
  - `account.methods`: "Sign-in methods" / "Bejelentkezési módok"
  - `account.passkeys`: "Passkeys: {n}" / "Jelkulcsok: {n}"
  - `account.addPasskey`: "Add a passkey" / "Jelkulcs hozzáadása"
  - `account.usePasskey`: "Use a passkey you already have" / "Meglévő jelkulcs használata"
  - `account.googleLinked`: "Google is linked" / "Google összekapcsolva"
  - `account.methodsHint`: "Add the other way you sign in, so your phone and your laptop open the same account. If that login already has an account, the two are joined." / "Add hozzá a másik bejelentkezési módodat, hogy a telefonod és a laptopod ugyanazt a fiókot nyissa meg. Ha ahhoz már tartozik fiók, a kettő összeolvad."
  - `account.merged`: "Accounts joined. Your days from both are here." / "Fiókok összevonva. Mindkettő napjai itt vannak."
  - `account.linkFailed`: "Couldn't link. Try again." / "Nem sikerült összekapcsolni. Próbáld újra."
  - `account.staffAccount`: "Both accounts have staff roles, so they can't be joined." / "Mindkét fiókhoz tartozik szerkesztői szerep, ezért nem vonhatók össze."
  - `account.googleTaken`: "This account already has a different Google login." / "Ehhez a fiókhoz már másik Google-fiók tartozik."
- [ ] **Step 5: Run** the two test files, then `./node_modules/.bin/vitest run`, `./node_modules/.bin/tsc --noEmit -p tsconfig.json` (then `rm -f tsconfig*.tsbuildinfo`) — Expected: all pass, tsc clean.
- [ ] **Step 6: Commit** `feat(app): sign-in methods in the Account sheet: add a passkey, link Google`.

### Task 3: Require a fresh sign-in before linking (owner decision, 2026-12-19)

Why: the final review found that a stolen session could attach its own login, which outlives sign-out (no unlink). Owner: "Yes, require a fresh sign-in".

**Files:** `day/store.py`, `day/server.py`, `tests/test_day_link.py`; `frontend/src/components/AccountSheet.tsx`, `frontend/src/day/dayState.ts`, `frontend/src/components/DaySheet.tsx`, `frontend/src/i18n.tsx`, `frontend/src/components/AccountSheet.test.tsx`, `frontend/src/i18n.test.ts` if strings are checked there.

**Interfaces:**
- `FRESH_SIGN_IN_S = 600` in `day/store.py`.
- `DayStore.session_age(token: str) -> int | None` (`@locked`): seconds since the session was made, `now - (expires - SESSION_TTL_S)`; None for an unknown or expired token. (Session expiry is set once at creation and never extended.)
- Every `/day/link/...` route (passkey start and finish, both flows; google) refuses a signed-in session older than `FRESH_SIGN_IN_S` with 403 `fresh_sign_in`, checked right after the 401 `sign_in` check and before the rate limiter or any body read. The token a link returns is new, so linking again right after stays possible.
- App: `linkError('fresh_sign_in')` → ActionError `'fresh'`, shown with `account.freshSignIn`:
  - en: "To add a sign-in method, sign out and sign in again, then add it within 10 minutes."
  - hu: "Új bejelentkezési mód hozzáadásához jelentkezz ki, majd be újra, és 10 percen belül add hozzá."
  The hint `account.methodsHint` gains nothing; the message appears only when the server refuses.

**Tests:**
- store: `session_age` is 0 for a new session, grows with the clock, None after expiry and for an unknown token.
- HTTP: with a clock advanced past 600 s after sign-in, each of `/day/link/passkey/register/start`, `/day/link/passkey/login/finish`, `/day/link/google` → 403 `fresh_sign_in`, nothing changed; at 599 s a link still works; the token returned by a link is fresh (a second link right after works).
- app: `linkError('fresh_sign_in')` maps to `'fresh'`; the string exists in both languages.

**Commit:** `feat: linking a sign-in method needs a sign-in from the last 10 minutes`.

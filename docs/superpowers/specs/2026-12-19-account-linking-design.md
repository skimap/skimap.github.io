# Account linking: passkey and Google on one account (approved design)

Owner approved, 2026-12-19: "Yes, with merging."

## Why
Today a passkey sign-up creates one account and Google sign-in another (`day/server.py` `_passkey` register creates an account; `_google` → `store.account_for_google` creates one). The owner wants a passkey on the phone and Google on the laptop to reach the same account.

## Design
- Account sheet (`frontend/src/components/AccountSheet.tsx`), new "Sign-in methods" section: shows whether the account has a passkey and whether Google is linked, with "Add a passkey" and "Link a Google account" (hu + en strings, docs/ux/rules.md).
- Server, new routes, all requiring the bearer session:
  - `POST /day/link/passkey/start|finish`: same WebAuthn flow as register, but the credential is added to the signed-in account (no new account).
  - `POST /day/link/google {credential}`: verify the id token; key = `_hmac(b"google:", sub)`; if no account has it → set `accounts.google` on the signed-in account (refuse 409 `google_already_linked` if this account already has a different Google id).
- Merging: if the passkey or Google login being linked already belongs to ANOTHER account, merge that account into the signed-in one (both sign-ins proven in one flow): move uploads, credentials, push subscriptions, reports (`update or ignore`, then drop leftovers), the google column; delete the other account's sessions and the account row. One transaction; logged.
- Refuse (409 `staff_account`) to merge an account listed in DAY_OWNERS or DAY_EDITORS (`store.role_of`): roles hang on the account id in the env file.
- `GET /day/me` gains `{"passkeys": n, "google": bool}`.
- No unlink (delete account exists). The per-account upload cap may be exceeded after a merge; that is fine.
- Tests: link both ways, merge moves uploads/reports/credentials, staff refusal, already-linked refusal, auth required, the rate limiter applies.
- After merging to main: update the day server on the VM (docs/SETUP-TODO.md step 3).

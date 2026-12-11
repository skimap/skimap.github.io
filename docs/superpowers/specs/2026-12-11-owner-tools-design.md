# Owner tools: duplicate check, rebuild button, upload notifications

Status: built (2026-12-11).

## Why

Visitors now add days through More → Add your day. The owner wants three things so that this runs without watching the server:

- the same day must not land on the map twice;
- a way to publish the map now instead of waiting for the nightly build;
- a phone notification when someone uploads, so reports and new days get looked at.

## Goals

- A second upload of a day that is already on the map is refused with a clear message, even when it was re-exported, renamed or sent from another tracking app.
- The owner can start the map build from Account and see the last build's state.
- The owner gets a normal phone notification from siterkep.hu when someone uploads (owner's choice: web push, no third party).

## Non-goals

- Notifications for anyone but owners.
- Notifications for reports. New reports can share the same channel later.
- Merging two uploads of one day.
- Telling the uploader who uploaded the original.

## Anti-goals

- Storing clock times or positions in clear. The store's rule stays: nothing identifying in clear, dates only.
- A third-party notification service.
- A GitHub token that can do more than run this repository's workflows.

## Constraints

- The day server is plain Python with sqlite on the owner's Oracle VM behind nginx (`live.siterkep.hu/day/`). `cryptography` is already installed; no new packages.
- The app is a PWA built with vite-plugin-pwa (generateSW). iPhone web push needs iOS 16.4+ and the site added to the Home Screen.
- Phone-first layout (375–390 px).

## Approaches considered

1. **Notifications: web push** (chosen by the owner). Pushes come from siterkep.hu itself, with no third party. It is the most code: keys, the subscription, the sender, and the service worker.
2. **Notifications: ntfy topic.** The quickest to build, but ntfy's server sees the message. Rejected by the owner.
3. **Notifications: in the app only.** No phone notification. Rejected by the owner.

For duplicates, an exact file hash alone was rejected: the same day exported again, or from another app, has different bytes. A fingerprint of the cleaned day catches both.

## Design

### 1. Duplicate check (server)

Each upload gets fingerprints, stored as HMACs with the server secret in a new table `fingerprints(upload, kind, value)`:

- **file**: the HMAC of the original file's sha256. It catches the same file sent again.
- **tp** (time-place): for every 10 seconds of the recording (absolute time, floored to 10 s), the HMAC of that bucket plus the roughly 10 m grid cell of the first point in it. One key per bucket.

An upload is a duplicate when:
- its file fingerprint matches; or
- at least 80 % of its `tp` keys are among one existing upload's `tp` keys.

The rule targets the same recording uploaded again (the owner's ask: "same track multiple uploads"), not two people recording the same runs. A re-export, or the same recording from another app, has the same times and nearly the same coordinates, so its keys match. A companion skiing the same runs is almost never in the same 10 m cell in the same 10 s, so they are not refused.

This holds across all accounts. A duplicate is refused with 409 `duplicate`: "This day is already on the map." (Hungarian: "Ez a nap már fent van a térképen."). Nothing is stored, and the attempt counts against the daily upload limit like any other. Deleting an upload deletes its fingerprints. Existing uploads get fingerprints from their stored originals the first time the server starts with this change.

### 2. Rebuild button (owner)

- **Settings:** the server reads `DAY_GITHUB_TOKEN` from `/etc/skimap-day.env`. It is a fine-grained token for `skimap/skimap.github.io` only, with the single permission "Actions: read and write". `DAY_GITHUB_REPO` defaults to that repository.
- `GET /day/admin/build` (owner): the latest run of `tiles.yml`, as `{state, started, finished}`. `state` is one of `queued`, `running`, `done`, `failed` or `none`.
- `POST /day/admin/build` (owner):
  - starts `tiles.yml` on `main` (`workflow_dispatch`);
  - answers 409 `already_running` while a run is queued or running;
  - answers 503 `no_token` when no token is set.
- **Account → Running the site:** a "Map build" row with the last state and time ("Done 14:47", "Running since 15:02"), and a "Rebuild the map now" button. While a run is queued or running, the button is disabled. A build takes about 30–50 minutes.

### 3. Upload notifications (web push)

- **Keys:** the server creates a VAPID key pair (P-256) on first start and keeps it in `DAY_DATA/vapid.pem` (mode 600).
- **Subscriptions:**
  - `GET /day/push/key` (owner) gives the public key.
  - `POST /day/push` (owner) stores the browser's subscription; `DELETE /day/push` removes it.
  - Only owners' subscriptions are kept, at most 5 per owner.
- **Sending:** after an upload is stored, the server sends a push without a payload to every owner subscription. It uses a VAPID JWT signed with `cryptography`, so no encryption code is needed.
  - It sends from a background thread with a 10 s timeout, so the upload's answer never waits on it.
  - A subscription answering 404 or 410 is deleted.
  - It sends at most one push per 10 minutes, so a burst of uploads gives one notification.
- **Service worker:** `public/push-sw.js` is added through `workbox.importScripts`.
  - On `push` it shows "siterkep.hu: someone added a day. Tap to review." (Hungarian: "siterkep.hu: valaki hozzáadott egy napot. Koppints az ellenőrzéshez."), in the browser's language.
  - On click it opens or focuses the app at `#review`, which opens Account → Reports to review.
- **Account → Running the site:** a "Notify me of new uploads" switch.
  - Turning it on asks the browser for permission, then subscribes.
  - Without push support it shows "Not available in this browser".
  - On an iPhone that is not running the Home Screen app, it shows "Add siterkep.hu to your Home Screen first".

## Left to the builder

- Exact grid for the time-place cells (about 10 m; any stable rounding).
- How the absolute time of each ski part is read from the cleaner's output.
- Layout details of the new rows, following the existing list and switch components.

## What the owner has to do

1. Create the fine-grained GitHub token. Put it in `/etc/skimap-day.env` as `DAY_GITHUB_TOKEN=...`.
2. Update the VM checkout and restart `skimap-day`.
3. On the phone, with the site on the Home Screen: Account → Notify me of new uploads → Allow.

The server guide gets these steps.

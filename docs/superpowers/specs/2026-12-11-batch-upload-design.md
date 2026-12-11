# Adding several days at once

Owner's request, 2026-12-11: "Batch uploading of gpx files should be permitted". Owner's ruling on the daily cap:
"Raise to 100".

## Why

People keep a season of GPX files and want to add them in one go. Today Add your day takes one file at a time.

## Design

- **Server limits.** `UPLOADS_PER_ACCOUNT` goes from 10 to 100 per day. `UPLOADS_PER_IP` goes from 30 to 150, so
  a family or hotel on one network is not stopped before the account limit (my call).
- **Picking.** The file picker takes several files (`multiple`), up to 100 per pick. Past 100, only the first
  100 are taken and a line says so.
- **One file picked:** exactly today's flow (preview with the day's numbers, then Add).
- **Several files picked:** each file is checked on the phone as today (size, GPX, cleaning). The sheet shows a
  list with one row per file:
  - the date and nearest resort, with the number of runs; or
  - why the file is left out: not a GPX, too large, or no skiing found (today's reject reasons).
- **Adding.** The footer button reads "Add N days" and uploads the files one at a time. Each row updates:
  - "Adding…", then "Added".
  - "Already on the map" (409 `duplicate`, from the owner-tools work).
  - "Failed", with a per-row Try again.
- **Server answers during a batch.**
  - `503 busy`: wait the server's Retry-After, then send the same file again.
  - `429 upload_limit`: stop. The rows not sent say "Daily limit reached, try tomorrow".
  - `401`: ask to sign in. The list stays, and adding carries on from the first unsent file after sign-in.
- **Interactions in sequence** (owner: "more considerate of user interactions one after another", my call):
  - Closing the sheet does not stop a running batch. Reopening it shows the list where it is.
  - Picking new files while a batch runs is not offered. The picker button is replaced by the progress until it
    ends.
  - When it ends, a summary line reads "N added, M already on the map, K left out", with "Add more" and the
    refreshed list of your days below.
- **Copy.** English and Hungarian for every new string, using the existing reject strings for left-out reasons.

## Not changing

- The single-upload server endpoint.
- The duplicate check.
- The owner's review.
- Each file still counts as one attempt against the daily limits.

## Approaches

- **Client-side queue over the existing endpoint (chosen).** The server needs only the cap change. It is
  phone-friendly, because one request at a time fits the server's two parse slots and a weak mountain
  connection.
- **A multi-file endpoint.** Rejected: bodies of up to 100 × 5 MB per request, all-or-nothing failures, and new
  server limits to design.

# What you need to do (quick list)

Plain checklist. Longer explanations are in `docs/setup-day.md` and `docs/setup-backups.md`.

## Where things stand

- Done on the branch `claude/clever-gates-kci1fs` and safe to merge:
  - Europe search and estimates.
  - Per-track reports.
  - The Studio server side: editor role, log and undo, bin, archive import, trims and cuts, slope-section decisions.
  - The nightly build reading tracks from the day server.
  - The Studio pages: sign-in, resort list, resort view with map and to-do list.
  - Studio tools: tracks, slope sections, Recent changes and the Bin, with their docs. All reviewed, and the final review's fixes are in.
  - Account linking: Account (round button by the search, or top right on a laptop) → Sign-in methods. It appears only after the day server on the VM is updated (step 3). Linking asks for a sign-in from the last 10 minutes. Every link and merge is written to the log.
  - A map fix: lift rides were drawn as light-blue runs on top of everything. They are grey dashed lines again.
- Until you run the archive import (step 5), the nightly map draws exactly what it draws today.

## 1. Merge the branch

GitHub, Pull requests, then New: base `main`, compare `claude/clever-gates-kci1fs`. Create it and merge.
"Deploy to GitHub Pages" and the nightly tiles build pick it up by themselves.

## 2. GitHub settings (skip if already there)

Repository, Settings, Secrets and variables, Actions:
- Secret `DAY_EXPORT_TOKEN`: the same value as `DAY_EXPORT_TOKEN` in `/etc/skimap-day.env` on the VM.
- Variable `DAY_URL`: `https://live.siterkep.hu/day`

## 3. Update the day server on the VM

```
sudo git -C /opt/skimap-src fetch --depth 1 origin main
sudo git -C /opt/skimap-src reset --hard FETCH_HEAD
sudo rsync -a --delete /opt/skimap-src/live/ /opt/skimap-live/live/
sudo rsync -a --delete /opt/skimap-src/day/ /opt/skimap-live/day/
sudo systemctl restart skimap-live skimap-day
curl -s http://127.0.0.1:8787/health; echo; curl -s http://127.0.0.1:8788/day/health; echo
```

Both must print `ok`. Don't touch nginx; it serves your game panel too.
This update also brings what the new map windows need: each day's km, status and track sketch for the **Your ski days** tiles, and the **Hide from map** action. Until it runs, the tiles show without them.
If `/opt/skimap-src` doesn't exist yet, do steps 1–5 of `docs/setup-day.md` first.

## 3b. Re-clean the stored days (once, after step 3)

The upload privacy trim now erases only day ends outside every resort, so older stored days are missing runs near their base. Run these on the VM, in this order (full commands and what they print are in `docs/setup-day.md`, "Re-cleaning the stored days"):

1. Step 3 above (update and restart the day server).
2. `python -m day.reclean --dry-run`: only prints the numbers.
3. `python -m day.reclean`: does it. Note the "run N" it prints; `--revert N` undoes it.

## 4. Make your father an editor

1. He opens `https://siterkep.hu/studio/` on his laptop and creates a passkey. The page shows his account ID.
2. On the VM, run `sudo nano /etc/skimap-day.env` and put the ID in `DAY_EDITORS=` (comma-separated if more than one).
3. Run `sudo systemctl restart skimap-day`, then he reloads the page.

You are the owner through `DAY_OWNERS=` (see `docs/setup-day.md` step 9 if that isn't set).

## 5. Import the old GPX archive into the server (once, when you are ready)

This moves the repo's `tracks/` (about 220 MB) onto the server, so the Studio can manage them.

```
sudo git -C /opt/skimap-src sparse-checkout set live day tracks
sudo git -C /opt/skimap-src fetch --depth 1 origin main
sudo git -C /opt/skimap-src reset --hard FETCH_HEAD
cd /opt/skimap-live && sudo -u skimap python3 -m day.archive /opt/skimap-src/tracks --data /var/lib/skimap-day
sudo git -C /opt/skimap-src sparse-checkout set live day
```

(The last line drops `tracks` from the VM again. Details: `docs/setup-day.md`, section 11.)

- Running it twice adds nothing new.
- After it, the nightly build takes the archive from the server; the repo's copy is no longer read.
- Do step 2 before this. Without the export token the build falls back to the repo's `tracks/`.
- Do the backups (step 6) before you rely on this.

## 6. Backups to the homeserver (if not done)

Follow `docs/setup-backups.md`: a nightly snapshot on the VM, a read-only SSH key, and the nightly rsync pull on the homeserver.

## 7. Check the next morning

GitHub, Actions, the latest tiles run, the log of the day step. It should say `source=live`.
- `cached` means the server could not be reached, so it used the last good copy.
- `skipped` means step 2 is missing.

## To continue the work later

Start a session and say: "continue the studio plan from Task 13 (or the first task without a complete line)".
- The plan is `docs/superpowers/plans/2026-12-19-studio.md`.
- The progress notes and rulings are in `docs/superpowers/plans/2026-12-19-studio-progress.md`.

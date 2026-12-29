# Setting up the "Add your day" server

This puts the small upload server for "Add your day" on your Oracle Cloud VM, so signed-in visitors can add their GPS day to the map. It is optional: until you redeploy the site in step 8, the website shows no "Add your day" row.

What you will have at the end: a small Python program (one Ubuntu Python package, plus git, rsync and sqlite3 as tools; no pip) that listens only on the VM itself, and your existing nginx in front of it, which passes `https://live.siterkep.hu/day/...` to it. There is no new domain and no new certificate. It keeps accounts, the visitors' original files and the cleaned ski parts on the VM's disk. Every night the site build downloads only the cleaned parts.

You need: the VM from `docs/setup-live.md` (Ubuntu 24.04, nginx already serving `live.siterkep.hu` over HTTPS, the `skimap` user and `/opt/skimap-live` from that guide), SSH access with sudo, and admin access to the GitHub repository. Commands marked "on the VM" go into an SSH session; "on your computer" into a terminal.

## 1. Install the packages (on the VM)

The signature checks for passkeys and Google come from Ubuntu itself; the GPX reader needs only Python's standard library.

```
sudo apt update
sudo apt install -y git rsync python3-cryptography sqlite3
```

Check: `python3 -c "import cryptography; print('ok')"` prints `ok`.

## 2. Put the code beside the live server (on the VM)

A small sparse checkout holds just the server folders, not the whole repository. The published server guide creates `/opt/skimap-src` when you update the live server; if it is not there yet, the clone line below creates it, and if it already exists, skip that line.

```
sudo git clone --depth 1 --filter=blob:none --sparse \
  --branch main \
  https://github.com/skimap/skimap.github.io /opt/skimap-src
sudo git -C /opt/skimap-src sparse-checkout set live day
sudo git -C /opt/skimap-src fetch --depth 1 origin main
sudo git -C /opt/skimap-src reset --hard FETCH_HEAD
sudo mkdir -p /opt/skimap-live
sudo rsync -a --delete /opt/skimap-src/day/ /opt/skimap-live/day/
ls /opt/skimap-live /opt/skimap-live/day/deploy
```

Check: the first list shows `day` (and `live`), the second shows `nginx-day-location.conf`, `skimap-day.env.example` and `skimap-day.service`.

## 3. Create the settings file with two secrets (on the VM)

`DAY_SECRET` keys the stored hashes (of Google account numbers and IPs). `DAY_EXPORT_TOKEN` is the password the nightly build uses to download the cleaned parts. Both come from `openssl rand -hex 32`. Keep a copy of the export token: you paste it into GitHub in step 7.

```
[ ! -e /etc/skimap-day.env ] \
  && sudo install -m 600 -o root -g root /opt/skimap-live/day/deploy/skimap-day.env.example /etc/skimap-day.env \
  && sudo sed -i "s/^DAY_SECRET=$/DAY_SECRET=$(openssl rand -hex 32)/" /etc/skimap-day.env \
  && TOKEN=$(openssl rand -hex 32) \
  && sudo sed -i "s/^DAY_EXPORT_TOKEN=$/DAY_EXPORT_TOKEN=$TOKEN/" /etc/skimap-day.env \
  && echo "Export token for GitHub: $TOKEN"
```

The commands stop at the first failure, so a missing example file creates nothing, and **if the settings file exists already they do nothing at all**: running them again would replace `DAY_SECRET` and lock out everybody who signs in with Google. They fill in the two empty lines the example has. Paste the token only into GitHub.

Never change `DAY_SECRET` after people have signed in with Google: their accounts would no longer be found. Save the whole file in your password manager now; the nightly backup leaves it out ([setup-backups.md](setup-backups.md)).

Leave `DAY_OWNERS` empty for now; step 9 fills it in. Everything else in the file is optional and explained in its comments (`sudo nano /etc/skimap-day.env`).

Check: `sudo grep -cE '^DAY_(SECRET|EXPORT_TOKEN)=.{64}$' /etc/skimap-day.env` prints `2`, and `ls -l /etc/skimap-day.env` shows `-rw-------`.

## 4. Install and start the service (on the VM)

```
sudo cp /opt/skimap-live/day/deploy/skimap-day.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now skimap-day
curl http://127.0.0.1:8788/day/health
```

Check: `systemctl status skimap-day` shows "active (running)" (press `q` to leave) and the curl prints `ok`. The service runs as the `skimap` user, keeps its data in `/var/lib/skimap-day` (systemd creates it, mode 0700) and is limited to 256 MB of memory. If it does not start, `sudo journalctl -u skimap-day -n 50` says why.

## 5. Route `/day/` through nginx (on the VM)

Certbot turned your `live.siterkep.hu` file into two server blocks. Paste the location block into the one that says `listen 443 ssl`, just above its `location / {` line:

```
cat /opt/skimap-live/day/deploy/nginx-day-location.conf
sudo nano /etc/nginx/sites-available/live.siterkep.hu
```

Use the file's own text. It looks like this:

```
location /day/ {
    client_max_body_size 6m;
    client_body_timeout 30s;
    access_log off;
    proxy_pass http://127.0.0.1:8788;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_read_timeout 30s;
}
```

Then:

```
sudo nginx -t && sudo systemctl reload nginx
```

`nginx -t` must say "syntax is ok" before the reload. Check, on your computer:

```
curl https://live.siterkep.hu/day/health
```

It prints `ok`. If it works on the VM but not from outside, the block is in the port 80 server block, or nginx was not reloaded. If uploads later fail with "file too large" below 5 MB, the `client_max_body_size 6m;` line is missing.

## 6. Create a Google sign-in client id (optional, on your computer)

Passkeys work without this. Google sign-in needs a free OAuth client id. It needs no client secret and no payment.

1. Open the Google Cloud console, APIs & Services, Credentials (`console.cloud.google.com/apis/credentials`). Create a project (any name) and set up the OAuth consent screen as External, with the app name "siterkep.hu" and your contact address. Publish it.
2. Create credentials, OAuth client ID, application type "Web application".
3. Under Authorised JavaScript origins add `https://siterkep.hu` and `https://www.siterkep.hu`. Redirect URIs are not needed.
4. Copy the client id (it ends in `.apps.googleusercontent.com`).

Use the same id in two places: the GitHub variable `GOOGLE_CLIENT_ID` (step 7) and, on the VM, the line `DAY_GOOGLE_CLIENT_ID=...` in `/etc/skimap-day.env`. Then `sudo systemctl restart skimap-day`.

Check (after step 8): the sign-in sheet shows a Google button.

## 7. Tell the website and the nightly build (on GitHub)

In the repository: Settings, Secrets and variables, Actions.

| Tab | Name | Value |
| --- | --- | --- |
| Secrets | `DAY_EXPORT_TOKEN` | the export token printed in step 3 |
| Variables | `DAY_URL` | `https://live.siterkep.hu/day` |
| Variables | `GOOGLE_CLIENT_ID` | optional, from step 6 |
| Variables | `SHORTCUT_URL` | optional, from step 12 |

`DAY_URL` and `GOOGLE_CLIENT_ID` are variables (public); the token is a secret. The deploy workflow builds the site with `DAY_URL` and `GOOGLE_CLIENT_ID`; the nightly tiles workflow uses `DAY_URL` and `DAY_EXPORT_TOKEN`. If one of them is missing, the nightly log says `day export: skipped` and the build goes on without visitor tracks.

## 8. Redeploy the site

Repository, Actions, "Deploy to GitHub Pages", Run workflow. When it finishes, the app shows an **Add day** button (bottom bar on a phone, **Add your ski day** at the top right on a laptop).

## 9. Sign in once and make yourself the owner

On your phone: tap the round Account button beside the search, and sign in with Google or a passkey. This creates your account. In Account, **Sign-in and account** shows your **Account ID** with a Copy button.

(Without the app at hand, the newest account on the VM is yours: `sudo sqlite3 /var/lib/skimap-day/day.db "select id, created from accounts order by rowid desc limit 5"`.)

Put the id into the settings file as `DAY_OWNERS=<your id>` (several owners: separate the ids with commas), then restart:

```
sudo nano /etc/skimap-day.env
sudo systemctl restart skimap-day
```

Check: reload the app. Account now has **Reports** under **Running the site**, with a count. That is where you restore, mark official or delete reported uploads. If it does not, `DAY_OWNERS` is empty or holds the wrong id.

If passkey sign-in fails because the site is served from another address, add that address to `DAY_ORIGINS` (comma-separated) in the settings file and restart.

## 10. Owner tools: the map update button and upload notifications

Account (for an owner) has **Map and backups** under **Running the site**. It holds **Map update**, with an **Update the map now** button, and **Notify me of new uploads and map problems**.

1. **The build button.** Create a fine-grained personal access token on GitHub (Settings, Developer settings, Personal access tokens) for the `skimap/skimap.github.io` repository only, with the repository permission **Actions: Read and write**. Put it into the settings file as `DAY_GITHUB_TOKEN=<token>` (and `DAY_GITHUB_REPO=<owner>/<name>` if the site lives in another repository), then restart:

   ```
   sudo nano /etc/skimap-day.env
   sudo systemctl restart skimap-day
   ```

   **Map and backups** in Account now shows the latest build ("Done 14:47", "Running since 15:02", ...). "No GitHub token on the server" means `DAY_GITHUB_TOKEN` is empty or the service was not restarted; "Could not reach GitHub" means the token is expired or revoked (or GitHub is down); the button stays usable once it is fixed.

2. **Notifications.** On your phone, open siterkep.hu as the **Home Screen app** (on an iPhone: Share, Add to Home Screen; a Safari tab cannot receive notifications and the switch says so). Account, **Notify me of new uploads and map problems**, and Allow. After that uploads send "siterkep.hu: someone added a day. Tap to review." (at most one per 10 minutes) and tapping it opens the reports. The same switch also brings the map warnings of point 4. The server creates its own push key (`vapid.pem`, mode 600, in `DAY_DATA`) the first time it starts, so there is nothing to configure. If the switch says notifications are not set up on the server, that key file could not be created or read (the rest of the day server still runs, and the log has a `push key` line with the error type): check the service log (`journalctl -u skimap-day`) and that the service can write to `DAY_DATA`, then restart it; if it says they are blocked for this site, allow notifications for siterkep.hu in the phone's settings.

3. **The nightly build.** GitHub's own schedule starts hours late, so the server starts the nightly itself: once a night, at `DAY_NIGHTLY` (`HH:MM` in UTC, default `02:17`; `off` turns it off), using `DAY_GITHUB_TOKEN`. It tries for 4 hours from that time, so a restart or a GitHub outage in the night is caught up, and an install at noon waits for the next night. It reads `latest.json` from `DAY_TILES` (default `https://tiles.siterkep.hu`) and does not start while automatic builds are paused. Only the nightly builds new European sun. GitHub's own schedule stays as a fallback: it does nothing when the map is less than 12 hours old.

   The tiles workflow with the `nightly` input must be on `main` **before** the server is updated, or GitHub refuses the start.

4. **Map warnings.** Every 15 minutes the server reads `latest.json` and the latest builds. When the map is more than 26 hours old, or a build failed since the map was published (only a newer map clears that; a run that decided not to build does not), or the build had to use an export of the ski days more than two nights old, the devices with the switch of point 2 on get one notification ("the map has not been updated for more than a day" or "the last map update failed. The old map stays up."), and one more when the map updates again (after a failed build, putting an older map back does not count: only the next publish does); tapping it opens the map. It says nothing while `latest.json` cannot be read, and without `DAY_GITHUB_TOKEN` it judges by the map's age only. A map put back with automatic builds paused gets old too, so it warns once. There is nothing to set up: `DAY_NIGHTLY=off` does not turn the warnings off.

   A push carries no text: the phone asks the server (`/day/push/why`, under the same nginx `/day/` block) what it was about. If it gets no answer, or nothing is waiting any more, it says there is news on the map.

5. **Back to the previous map.** The studio (`https://siterkep.hu/studio/`) shows above the list of resorts when the live map was made, and, when there is an earlier one, the button **Back to the previous map**, for the owner and editors. It starts the *Back to the previous map* workflow (`undo.yml`, see [setup-r2.md](setup-r2.md)) with the same `DAY_GITHUB_TOKEN`; it takes a few minutes, automatic builds then stay paused until **Update the map now**, and **Recent changes** records who pressed it. No build starts while it runs, and it does not start while a build runs. `undo.yml` must be on `main` **before** the server is updated: the server asks GitHub about it before every start, so without it "Update the map now" and the nightly fail too.

6. **"Your day is on the map".** Any signed-in account can turn this on for a device (`/day/push/day`), separately from the owner switch; one browser has one push address, and each use is turned off on its own. Every 5 minutes, when uploads are waiting and `latest.json` names a new map version, the server reads that map's `descents.json` (up to 40 MB, only the file names are kept). A day it holds changes from **Tonight** to **On the map** in the person's list at once, at any hour and also without the push key, so an early **Update the map now** shows there too. Then it pushes once per person whose day the map holds: one day, or "several days". Pushes go out between 8 and 21 Hungarian time only: a map built at night is announced at 8. A day hidden or taken off the map meanwhile is not announced; it waits until it is back. Signing out also removes that device's push address. A read that fails is tried again. There is nothing to set up; without the push key nothing is sent and the days keep waiting to be announced.

## 11. The studio: editors and the archive import

The studio (`https://siterkep.hu/studio/`) is where editors sort and fix tracks and slope sections. This step makes editors and moves the old GPX archive onto the server, once.

1. **Update the server code (on the VM).** Do the commands under "Updating" below (the sparse checkout's `day` folder now carries `resorts.json`), then `sudo systemctl restart skimap-day`. Check: `curl -s http://127.0.0.1:8788/day/health` prints `ok`.

2. **Make an editor.** The editor opens `https://siterkep.hu/studio/` on their laptop and creates their passkey; the page shows their account ID. On the VM, put the ID into `DAY_EDITORS=` in `/etc/skimap-day.env` (several editors: separate the ids with commas), then restart:

   ```
   sudo nano /etc/skimap-day.env
   sudo systemctl restart skimap-day
   ```

   Check: the editor reloads the studio and it lists resorts. Editors never get the map update button, the bin emptying or Recent changes; those stay with the owners.

   If an editor signs in on a second device with another method (say Google instead of the passkey), they should link it to their account (Account, Sign-in methods; this needs a sign-in from the last 10 minutes), not make a second account: the editor role is tied to the account ID and would not apply to the new one.

3. **Import the archive once (on the VM).** Done for the live server: it has the recordings, and its backup too. A new server gets them back from a backup ([setup-backups.md](setup-backups.md)). Since December 2026 the recordings are not in the repository; only its old versions hold them, so without a backup take them from there:

   ```
   sudo git -C /opt/skimap-src fetch --depth 1 origin 7edcb0cea2554601e9adbce74564b8556dd5f8ee
   sudo git -C /opt/skimap-src sparse-checkout add tracks
   sudo git -C /opt/skimap-src reset --hard FETCH_HEAD
   cd /opt/skimap-live && sudo -u skimap python3 -m day.archive /opt/skimap-src/tracks --data /var/lib/skimap-day
   sudo git -C /opt/skimap-src sparse-checkout set live day
   ```

   Then update the server code again ("Updating" below). The import prints `archive import: N on the map, N unsorted, N duplicates, N without readable points`, then the count per resort. Check: "on the map" is 146, the number of files in `tracks/raw/all` (every one of them is imported, even byte-identical ones). The other files are unsorted: they stay off the map until someone presses "Add to map" in the studio. Running the import again adds nothing. The service keeps running meanwhile, and nginx is not touched.

4. **Check the next build.** Run "Update the map now" (Account, as owner) or wait for the night. The nightly log of the day step says `day export: <n> parts, <m> archive files (live)`, and the map looks exactly as before.

5. **If the day server is down at night.** The build uses the last good export, which the tiles workflow keeps encrypted in the GitHub Actions cache; the log then says `(cached)`. The order is live, then cached. If neither is available, the build stops without publishing, and the site keeps the previous map. Rotating `DAY_EXPORT_TOKEN` drops the cached export (it cannot be decrypted with the new token); the next night that the server answers caches it again.

6. **Good to know.** The resort list behind the offline downloads and the sun data comes from the tracks the build received (`build/gpx`). A resort whose only tracks are hidden gets no offline or sun data until one of them is restored.

### Working through a big pile

This part is for the person doing the sorting, not for whoever runs the server. Open the studio, pick a resort, and the tracks are on the right. Start with **Unsorted**.

1. Click a file in the list (or a track on the map). It opens, and its track is outlined in amber on the map.
2. Look at it. Press **Approve** if it is good, or **Bin** if it is not. The next file opens by itself, so you can keep going.
3. Made a mistake? **Undo** takes back only your own changes, one at a time.

Keys you can use instead of the buttons:

| Key | What it does |
| --- | --- |
| A | Approve |
| B | Bin |
| H | Hide run |
| O | Mark as official (this approves the file as well) |
| U | Take the official mark back; the file stays approved |
| Z | Undo |
| K / J | Previous / next file |
| V, T, X, S | Select, Trim, Cut, Section tools (left side) |
| N | Jump to the next GPS jump on the timeline |
| Delete | Cut out the part of the timeline you have selected |
| Esc | Clear the selection |

- **Filters.** The chips above the list (Unsorted, Reported, Warnings, Approved, Official, All) narrow the list; the search box finds a file by name. Files are grouped by season and day. Click one to select it, Shift-click to select a range, Ctrl-click to add or remove single files. "Slope sections to review" is a collapsible group above the files.
- **The map.** Click a track to select it. Where several tracks lie on top of each other a small card lets you choose.
- **The timeline under the map.** It shows the speed. A red mark is a GPS jump (the position suddenly leaps). Drag the handles to trim the start or end, drag along the line to look at a spot, press N to go to the next jump, and use "Cut this jump" to remove one.
- **Approve clean files.** The button "Approve clean files…" tells you how many files qualify (no warnings, no open report, not edited, not yet approved) and lists the first 20 names. It approves up to 500 at a time. Check the preview, confirm once, and if you change your mind a single Undo reverses the whole batch.

Editors and owners can upload without the daily limits that visitors have.

**One-time step for the server owner.** The privacy trim used to erase too much at the start and end of a day, and now it only erases what lies outside every resort. After updating the server (see Updating), run `python -m day.reclean` once to fix the days already stored. The exact commands, `--dry-run` and `--revert` are under "Re-cleaning the stored days" below.

### Hiding a slope section

A hidden section leaves the Studio's map at once and other people's open maps within about 10 minutes (the app reads the hidden section ids from the public `/day/hidden` when it opens and every 10 minutes), without a build. The stretch is drawn as an official run where there is one. Its steepness colours, contours and dividing lines are part of the map's files and stay until the next build, and so do trims and cuts. Only segment ids leave the server, by map version; nothing about tracks, people, notes or times.

A hide made against an older map version (while a newer one was already being built) shows again on the newer map until the following build.

## 12. The iPhone shortcut (on an iPhone or a Mac)

A web app cannot be in the iPhone's Share menu, a shortcut can. It sends the shared GPX to `/day/shortcut` with the person's own key, which only adds days. Somebody with an iPhone or a Mac makes it once, in Apple's Shortcuts app; everyone else installs it from its iCloud link. The day server has to run a version that knows `/day/shortcut` first.

**Never type a real key into the shortcut you share.** Leave `KEY` there and answer the question like everybody else.

1. New shortcut, named `siterkep`. In its details turn on **Show in Share Sheet**; in "Receive ... from Share Sheet" leave only **Files**.
2. Add the action **Text** and write `KEY` in it.
3. Add **Get Contents of URL**: URL `https://live.siterkep.hu/day/shortcut`, Method **POST**, one header with the name `Authorization` and the value `Bearer ` (with the space) followed by the variable **Text**; Request Body **File**, File **Shortcut Input**.
4. Add **Show Result** with **Contents of URL**.
5. In the details, under **Setup**, add a question for the Text action: "Illeszd be a siterkep kulcsodat / Paste your siterkep key", with no default answer.
6. Share, **Copy iCloud Link**. It looks like `https://www.icloud.com/shortcuts/` and 32 letters and digits.
7. On GitHub, in the repository: Settings, Secrets and variables, Actions, Variables, a new variable `SHORTCUT_URL` with that link. Then run the deploy workflow. The app takes no address but Apple's.

Check: Account on siterkep.hu, **iPhone shortcut**, **Make a key**, copy it, open the shortcut from the page, paste the key. Share a GPX from Files with **siterkep**: a sentence says how many descents were added. Share the same file again: it says that the day is already there. Then switch the key off in Account and share once more: it says that the key is not valid.

A change to the shortcut does not reach the copies people have installed, and needs a new link.

## Updating

When new server code is pushed (this also updates the live group server, which shares the checkout):

Update the day server before the new website goes live: the new server works with the old app, but the old server has no "your day is on the map" notifications, so the new app hides them until the server is updated. The old server also lists no hidden sections, so those wait for the build until then. The old server ignores a date the person corrected and gives none back, so the app then shows when a day was added, and says so. After the update the server reads the missing dates from the stored originals by itself.

```bash
sudo bash /opt/skimap-src/day/deploy/update.sh
```

It says what it did and goes back by itself when a server does not answer; how to go back by hand is in [operations.md](operations.md). Accounts and uploads are on disk and are kept; running live groups recover by themselves. If the `.service` file or the nginx block changed, copy it again as in steps 4 and 5, then `sudo systemctl daemon-reload` or `sudo nginx -t && sudo systemctl reload nginx`.

It always takes the newest `main`, whichever branch the checkout was first made from (a checkout cloned from the old feature branch would keep following it with a plain `git pull`). Never edit files in `/opt/skimap-src`: the reset replaces them.

## Re-cleaning the stored days

The cleaning rules decide which points of an upload become ski runs. The privacy trim leaves an end of a day whole when it is at a lift or on a slope, so days stored under the older, stricter rule are missing the runs near their base. After updating the code (see Updating), run this once on the VM. It reads the local store only and uploads nothing; the service need not be stopped.

```
RUN='set -a; . /etc/skimap-day.env; set +a; cd /opt/skimap-live && sudo -E -u skimap python3 -m day.reclean'
sudo bash -c "$RUN --dry-run"    # prints the numbers, changes nothing
sudo bash -c "$RUN"              # does it, prints "run N" and what it could not carry over
```

(The settings file is readable by root only, so the first part loads it as root and passes it on with `-E`; it gives the program `DAY_SECRET` and `DAY_DATA`. Without `DAY_SECRET` the days are still re-cleaned, only the duplicate-check keys are not refreshed.) Every upload that still has its original is cleaned again, the bin included, and its runs are replaced. What the editor did stays: checked, bin and map state, date and resort; hidden and official flags and reports on a run move to the new run that overlaps it most in time; trims and cuts move to the same moments of the track. Anything that cannot move (a trim whose moment is no longer in the track, a report on a run nothing overlaps) is printed. Afterwards press **Update the map now** (Account): a day that now has fewer, longer runs misses some of them on the map until the next build. A second run changes nothing. To undo a run: `sudo bash -c "$RUN --revert N"`, with the run number it printed; this puts back the old runs, flags, trims, cuts and reports, and drops anything done to those days since.

## Backups

Everything the day server keeps is in `/var/lib/skimap-day`. For automatic nightly copies pulled by your homeserver, follow `docs/setup-backups.md`. A one-off safe copy while it runs:

```
sudo sqlite3 /var/lib/skimap-day/day.db ".backup '/root/day-$(date +%F).db'"
sudo tar czf /root/day-originals-$(date +%F).tgz -C /var/lib/skimap-day originals
```

Copy the two files somewhere off the VM. To restore, follow [operations.md](operations.md): a `day.db` copied over a running or not fully emptied folder silently brings the old state back. If the disk fills up, `sudo du -sh /var/lib/skimap-day` shows the size; lowering `DAY_MAX_UPLOADS` stops new uploads sooner.

## Removing it

On the VM:

```
sudo systemctl disable --now skimap-day
sudo rm /etc/systemd/system/skimap-day.service /etc/skimap-day.env
sudo rm -r /opt/skimap-live/day /var/lib/skimap-day
```

Then take the `location /day/` block out of the nginx file and run `sudo nginx -t && sudo systemctl reload nginx`. On GitHub, delete the `DAY_URL` variable (and `GOOGLE_CLIENT_ID`, `DAY_EXPORT_TOKEN`) and redeploy: the site hides every day feature when `DAY_URL` is empty. This deletes every account, upload and original for good.

## What is stored

On the VM only, in `/var/lib/skimap-day` (mode 0700, readable by the `skimap` user and root):

- the originals: a GPX file with each upload's whole route, heights and times, gzipped, under `originals/` with a random name. What else was in the visitor's file (a name, a note, a pulse) is not kept; at its start the server takes it out of files stored before 2026-12-27 too. They hold the real dates, clock times and positions, including the start and end of the day. They leave the VM only in the backup ([setup-backups.md](setup-backups.md));
- accounts: a random id and the date the account was created, and a name if the person gave it one (no email);
- uploads: the date each was added, the date of the ski day (from the file, or as the person corrected it; only their own account is told it), its season and its cleaned parts;
- sessions, as hashes (the token itself is not stored);
- the key of the iPhone shortcut, for each account that made one: its hash, the day it was made, its last use and how many days it added;
- IPs, as keyed hashes (keyed with `DAY_SECRET`), in the daily counters that enforce the upload and sign-up limits;
- passkey public keys;
- push addresses, as they are (they are needed to send): the owners' devices, and at most 5 devices of each account that asked to be told when its day is on the map. An address goes with the account, when that switch is turned off, at sign-out, and when the push service says it is gone;
- the ids of uploads not yet seen on the map, without a time, and for at most a day what a push to a device was about;
- for Google sign-ins, only a keyed hash of Google's account number (never the email or the number itself);
- reports, with their reason;
- `deleted.txt`: the random ids of deleted uploads and accounts and the hashes of switched-off shortcut keys, so that a restored backup does not bring them back.

What leaves the VM is only the cleaned ski parts the nightly build downloads: no date apart from the season (like `2025-26`), no clock times, and the first and last 300 m of the day trimmed away, except at an end that is at a ski lift or on a slope (`day/slopes.py`). Neither nginx (`access_log off` in the block) nor the day server writes an access log.

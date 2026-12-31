# Running siterkep.hu: update, go back, restore

The one page for the servers, the site and the map once they are set up. Setting up is in [setup-live.md](setup-live.md), [setup-day.md](setup-day.md), [setup-r2.md](setup-r2.md) and [setup-backups.md](setup-backups.md).

"On the VM" means an SSH session on the Oracle machine, "on the homeserver" one on the machine that keeps the backups.

## What runs where

| Part | Where | What brings a new version there |
|---|---|---|
| The site | GitHub Pages, behind Cloudflare | every push to `main`, after the checks (`deploy.yml`) |
| The map files | Cloudflare R2, `tiles.siterkep.hu` | the nightly build, a push that changes `tools/`, or **Update the map now** (`tiles.yml`) |
| The live group server and the day server | the VM, `/opt/skimap-live` | you, with the script below |
| Our own weather server | the VM, Docker, `skimap-weather` | you, with `weather.sh` ([setup-weather.md](setup-weather.md)) |
| Backups | the VM makes one a night, the homeserver fetches it | their timers |

## Update both servers (on the VM)

```bash
sudo bash /opt/skimap-src/day/deploy/update.sh
```

It fetches the newest `main`, keeps the version that ran until now, restarts both servers and waits for each to answer. If one does not, it puts the earlier version back by itself. At the end it says if a `.service` file differs from the one in the repository, and prints the command that copies it. It never touches nginx, `/etc/skimap-day.env` or the data.

**The servers first, then the site.** A new server works with the old app. When a change needs both, update the servers from the branch before you merge it:

```bash
sudo SKIMAP_REF=name-of-the-branch bash /opt/skimap-src/day/deploy/update.sh
```

Which version runs:

```bash
curl -s https://live.siterkep.hu/health; echo; curl -s https://live.siterkep.hu/day/health; echo
```

Both answers begin with `ok`, then comes the commit.

## Raise the most days the server keeps (on the VM)

Account warns the owner from 80% of `DAY_MAX_UPLOADS` (20,000 unless set); at the limit nobody can add a day. To make it 40,000:

```bash
sudo sed -i -E 's/^#?DAY_MAX_UPLOADS=.*/DAY_MAX_UPLOADS=40000/' /etc/skimap-day.env
sudo grep DAY_MAX_UPLOADS /etc/skimap-day.env
sudo systemctl restart skimap-day
```

The second command must print `DAY_MAX_UPLOADS=40000`. If it prints nothing, add that line with `sudo nano /etc/skimap-day.env`. Look at the free space too (`df -h /var/lib`): below 500 MB uploads stop whatever the limit is.

## The snow model

It predicts the snow on the slopes' cards and learns by itself every night after 01:00 UTC, from what skiers answered. **Snow model** in the owner's Account shows how it does. What it did last night, on the VM: `journalctl -u skimap-day --since today | grep "snow model"`.

If it learned nonsense (somebody sent false answers, say), look at the answers, delete the bad ones and let it begin again from the first version. The good answers stay, and it learns from them the next night:

```bash
sudo python3 -c "import sqlite3; d=sqlite3.connect('/var/lib/skimap-day/day.db'); print(*d.execute('select day, resort, count(*), avg(point) from snow_answers group by 1, 2 order by 1 desc limit 40'), sep='\n')"
sudo systemctl stop skimap-day
sudo -u skimap python3 -c "import sqlite3; d=sqlite3.connect('/var/lib/skimap-day/day.db'); d.execute('delete from snow_answers where day=? and resort=?', ('2027-01-12', 'Name of the resort')); d.execute('delete from snow_models'); d.commit()"
sudo systemctl start skimap-day
```

## The lists made by hand, about once a season

A build only reads these files in `tools/`; each program says at its top what it needs and how long it takes. Run them on a computer with the repository, then open a pull request with the changed file.

| File | What it is for | Program |
|---|---|---|
| `status_names.tsv.gz` | the names and measures by which the reports on lifts and slopes find their lines, and the hours of lifts in South Tyrol. Make it again when a resort shows a list but nothing turns faint | `python -m tools.status_names KEEP_DIR` |
| `huts.tsv.gz` | the huts, bars and toilets. It writes a second copy, `day/huts.tsv.gz`, for the day server: commit both, then update the server | `python -m tools.huts` |
| `hut_info.tsv.gz` | their hours, websites and phones, after `huts.tsv.gz` | `python -m tools.hut_info WORK_DIR` |

## Going back

### The servers (on the VM)

```bash
sudo bash /opt/skimap-src/day/deploy/update.sh back
```

This is the version before the last update. The data stays as it is. The version before that one: `sudo SKIMAP_REF=<branch or tag> bash …/update.sh`.

### The site (on GitHub)

1. Open the pull request that broke it and press **Revert**, then merge the pull request this makes. The checks run and the site is deployed again, in about ten minutes.
2. Faster, if the last good deploy is recent: Actions, *Deploy to GitHub Pages*, open the last good run, **Re-run all jobs**. The next push to `main` deploys the newest code again, so still do the revert.

Phones that have the app open change to the version that is up by themselves: at the next start before the first touch, or after a few quiet seconds. Until then the map shows a **New version · Update** button; **Update the app** under More does the same.

If the deploy refuses because the map's `latest.json` cannot be read and the fix cannot wait: Run workflow, and tick *without_map_check*.

### The map

Press **Back to the previous map** in the studio, or see "Back to the previous map" in [setup-r2.md](setup-r2.md). Automatic builds stay paused until **Update the map now**. This has not been tried for real yet: do it once on a quiet day and write the date into [SETUP-TODO.md](SETUP-TODO.md).

## Restoring the day server's data

You need a dated folder from the homeserver (`/srv/skimap-backups/…`), and, if the VM itself was lost, the two files from your password manager (see "What the backup does not hold" in [setup-backups.md](setup-backups.md)).

1. On the homeserver, pack the newest good copy, and bring the file to the VM, for example with `scp` through your own computer:

   ```bash
   sudo tar czf /root/skimap-restore.tgz -C /srv/skimap-backups/latest day.db originals
   ```

   If you restore an **older** copy, take `deleted.txt` from the **newest** one all the same. It lists what people have deleted since, and the server deletes it again at its next start. Without it their days come back.

   ```bash
   sudo cp /srv/skimap-backups/latest/deleted.txt /root/ 2>/dev/null || echo "nobody has deleted anything yet"
   ```

2. On the VM, stop the server and put today's data aside. Nothing is deleted yet:

   ```bash
   sudo systemctl stop skimap-day
   ```
   ```bash
   sudo mv /var/lib/skimap-day /var/lib/skimap-day.before-restore && sudo install -d -m 700 -o skimap -g skimap /var/lib/skimap-day
   ```

   The whole folder has to move. A `day.db-wal` or `day.db-shm` left beside a restored `day.db` silently brings the old state back.

3. On the VM, unpack the copy, and put `deleted.txt` beside it if there is one:

   ```bash
   sudo tar xzf /root/skimap-restore.tgz -C /var/lib/skimap-day
   ```
   ```bash
   [ ! -e /root/deleted.txt ] || sudo cp /root/deleted.txt /var/lib/skimap-day/
   ```
   ```bash
   [ ! -e /var/lib/skimap-day.before-restore/vapid.pem ] || sudo cp /var/lib/skimap-day.before-restore/vapid.pem /var/lib/skimap-day/
   ```

   On a new VM `vapid.pem` comes from your password manager.

4. On the VM, give the files back to the server and start it:

   ```bash
   sudo chown -R skimap: /var/lib/skimap-day && sudo chmod -R u=rwX,go= /var/lib/skimap-day
   ```
   ```bash
   sudo systemctl start skimap-day && sleep 3 && curl -s http://127.0.0.1:8788/day/health
   ```

5. Sign in on the site and look at your own ski days. When everything is there, press **Update the map now**, and only then remove `/var/lib/skimap-day.before-restore`.

**Try it once without risk** (on the homeserver; it changes nothing in the backup):

```bash
sudo python3 -c "import sqlite3; d=sqlite3.connect('file:/srv/skimap-backups/latest/day.db?mode=ro&immutable=1', uri=True); print(d.execute('pragma integrity_check').fetchone()[0], '|', d.execute('select count(*) from uploads').fetchone()[0], 'uploads')"
```

It should print `ok` and the number of uploads you expect.

## Who tells you when something stops

| What | How you hear of it |
|---|---|
| The map is older than 26 hours, or a build failed | a push from the day server, if **Notify me of new uploads and map problems** is on |
| The day server or the VM is down | nobody, unless an outside service watches it. Make a free monitor (UptimeRobot, say) for `https://live.siterkep.hu/health` and `https://live.siterkep.hu/day/health` |
| Our own weather server is down | nobody, unless the monitor for `https://live.siterkep.hu/health` also watches for the words `weather down`. Visitors still get a forecast ([setup-weather.md](setup-weather.md)) |
| A night has no good backup | an email, if `SKIMAP_BACKUP_PING` is set. **Map and backups** in your Account shows it too, once it is set up, but only when you look ([setup-backups.md](setup-backups.md)) |
| The app crashed on somebody's phone | the day server's log, on the VM: `journalctl -u skimap-day --since today \| grep "app error"` |

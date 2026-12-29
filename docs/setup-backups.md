# Backups of visitors' tracks to the homeserver

Every night the VM copies the day server's data into a snapshot folder. Later the homeserver logs in and pulls that snapshot. The backup is pull-based: the VM holds no key to the homeserver and cannot write to it. The homeserver's key can only read the snapshot folder, because its login runs nothing but read-only rsync.

What you get on the homeserver: `/srv/skimap-backups/2026-12-19T0420Z/`, one folder per night, and `latest` pointing at the newest. Each folder holds `day.db`, a consistent copy of the database with accounts, uploads, parts and reports, and `originals/`, every GPX file as uploaded (the imported archive's files live in the same folder). A file that did not change since the night before is hard-linked, not stored again, so 30 nights cost little more than one. The pull checks each copy (age, SQLite integrity, upload count, and that every archive track still has its original) before it becomes `latest`.

You need: the VM from `docs/setup-day.md` with the day server running, and a Linux homeserver with systemd, rsync and python3 that can reach the VM over SSH.

Commands marked "on the VM" go into an SSH session on the VM, "on the homeserver" into one on the homeserver.

## 1. The nightly snapshot (on the VM)

Update the code first (see [operations.md](operations.md)), so that `/opt/skimap-live/day/snapshot.py` exists:

```bash
sudo bash /opt/skimap-src/day/deploy/update.sh
```

Create the backup account, then install the timer and try it once:

```bash
sudo adduser --system --group --shell /bin/sh --home /home/skimap-backup skimap-backup
sudo cp /opt/skimap-live/day/deploy/backup/skimap-day-snapshot.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now skimap-day-snapshot.timer
sudo systemctl start skimap-day-snapshot.service
journalctl -u skimap-day-snapshot -n 5 --no-pager
```

The last line should print `snapshot: N uploads, N parts, N originals`.

## 2. A read-only key for the homeserver

On the homeserver, create its key:

```bash
sudo install -d -m 700 /etc/skimap-backup
sudo ssh-keygen -t ed25519 -N '' -C skimap-backup -f /etc/skimap-backup/id_ed25519
sudo cat /etc/skimap-backup/id_ed25519.pub
```

On the VM, allow that key, and only for read-only rsync of the snapshot folder. Paste the `.pub` line where it says `ssh-ed25519 AAAA...`:

```bash
sudo install -d -m 700 -o skimap-backup -g skimap-backup /home/skimap-backup/.ssh
echo 'command="/usr/bin/rrsync -ro /var/lib/skimap-day-backup/",restrict ssh-ed25519 AAAA... skimap-backup' \
  | sudo tee /home/skimap-backup/.ssh/authorized_keys
sudo chown skimap-backup:skimap-backup /home/skimap-backup/.ssh/authorized_keys
sudo chmod 600 /home/skimap-backup/.ssh/authorized_keys
```

`rrsync` comes with the `rsync` package on Ubuntu 24.04. With `restrict`, the key cannot open a shell, forward ports or write anything.

## 3. The nightly pull (on the homeserver)

Copy the four files from `day/deploy/backup/` in this repository to the homeserver, for example with `scp`. Then:

```bash
sudo install -m 755 skimap-backup-pull.sh /usr/local/bin/
sudo install -m 600 skimap-backup.env.example /etc/skimap-backup.env
sudo cp skimap-backup-pull.{service,timer} /etc/systemd/system/
sudo install -d -m 750 /srv/skimap-backups
```

If your homeserver keeps data elsewhere, change `SKIMAP_BACKUP_DIR` in `/etc/skimap-backup.env`.

**Be told when a night has no good copy.** Make a free check at healthchecks.io (or a service like it): period 1 day, grace 12 hours. Put the address it gives into `SKIMAP_BACKUP_PING=` in `/etc/skimap-backup.env`. The pull calls it after every good copy, and the service sends you an email when a call does not come, whether the VM, the homeserver or the copy itself is the reason. The call carries no data.

Accept the VM's host key once, then run the first pull by hand:

```bash
sudo ssh -i /etc/skimap-backup/id_ed25519 -o StrictHostKeyChecking=accept-new skimap-backup@live.siterkep.hu true
sudo systemctl daemon-reload
sudo systemctl start skimap-backup-pull.service
journalctl -u skimap-backup-pull -n 5 --no-pager
sudo systemctl enable --now skimap-backup-pull.timer
```

The `ssh ... true` line prints a refusal from rrsync. That is expected: it only records the host key. The journal should end with `backup ok: N uploads, ...`, and `/srv/skimap-backups/latest` should exist.

## 4. See the copies in the app

In your Account, **Map and backups** has a **Backup** row. It shows when the last good copy was saved and which of the last 14 nights have one. It turns red after 36 hours without the report of a new copy, and the first page of Account then counts a problem. The VM cannot see the homeserver, so the pull reports the names of its dated folders after every good copy, with a token that can do nothing else.

On the VM, make the token, put it into the settings and restart the server. A token that is already there is kept, so these can be run again. The last command shows the line for the homeserver:

```bash
sudo grep -q '^DAY_BACKUP_TOKEN=.' /etc/skimap-day.env || {
  sudo sed -i -e '/^DAY_BACKUP_TOKEN=/d' -e '$a\' /etc/skimap-day.env
  echo "DAY_BACKUP_TOKEN=$(openssl rand -hex 32)" | sudo tee -a /etc/skimap-day.env > /dev/null
}
sudo systemctl restart skimap-day
sudo sed -n 's/^DAY_BACKUP_TOKEN=/SKIMAP_BACKUP_REPORT_TOKEN=/p' /etc/skimap-day.env
```

On the homeserver, fetch the newest script, open the settings, and put that line at the end (in place of an empty `SKIMAP_BACKUP_REPORT_TOKEN=`):

```bash
curl -fsSL https://raw.githubusercontent.com/skimap/skimap.github.io/main/day/deploy/backup/skimap-backup-pull.sh -o /tmp/skimap-backup-pull.sh
sudo install -m 755 /tmp/skimap-backup-pull.sh /usr/local/bin/
sudo nano /etc/skimap-backup.env
```

Then make a copy now, which also reports the ones from earlier nights:

```bash
sudo systemctl start skimap-backup-pull.service
journalctl -u skimap-backup-pull -n 5 --no-pager
```

The journal should say `backup ok`, and not `the site was not told about it`. If it does say that, with `error: 401` above it, the copy is good but the two tokens differ: run both blocks again, and replace the old `SKIMAP_BACKUP_REPORT_TOKEN=` line. `SKIMAP_BACKUP_REPORT_URL` changes the address, for a server other than `live.siterkep.hu`.

## What the backup does not hold

Two files on the VM are left out on purpose, because they are secrets. Without them a restore is not complete:

- `/etc/skimap-day.env`. It holds `DAY_SECRET`. Without the same `DAY_SECRET` **nobody who signs in with Google gets back to their account**, for good.
- `/var/lib/skimap-day/vapid.pem`, the key for notifications. Without it everybody has to turn notifications on again.

Save both in your password manager once, and again when you change the settings file. Show them on the VM, and paste them nowhere else:

```bash
sudo cat /etc/skimap-day.env
```

```bash
sudo cat /var/lib/skimap-day/vapid.pem
```

## Checking and restoring

- `systemctl list-timers 'skimap*'` shows the next run on either machine. A failed pull is retried every 30 minutes. A night the homeserver was off is pulled when it is back on.
- A pull fails on purpose if the snapshot is over 36 hours old, which means the VM timer stopped. It also fails if the database copy is damaged. In both cases `latest` keeps pointing at the last good copy.
- When a visitor deletes a day, it leaves the next snapshot. Older dated copies keep it until they expire, after `SKIMAP_BACKUP_KEEP` nights (30 by default). `deleted.txt` in the snapshot lists the random ids of what was deleted, so that restoring an older copy does not bring it back.
- The steps for restoring, and a try without risk, are in [operations.md](operations.md), "Restoring the day server's data". They are only there, so that they cannot drift apart.

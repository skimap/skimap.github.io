# Backups of visitors' tracks to the homeserver

Every night the VM copies the day server's data into a snapshot folder. Later the homeserver logs in and pulls that snapshot. The backup is pull-based: the VM holds no key to the homeserver and cannot write to it. The homeserver's key can only read the snapshot folder, because its login runs nothing but read-only rsync.

What you get on the homeserver: `/srv/skimap-backups/2026-12-19T0420Z/`, one folder per night, and `latest` pointing at the newest. Each folder holds `day.db`, a consistent copy of the database with accounts, uploads, parts and reports, and `originals/`, every GPX file as uploaded (the imported archive's files live in the same folder). A file that did not change since the night before is hard-linked, not stored again, so 30 nights cost little more than one. The pull checks each copy (age, SQLite integrity, upload count, and that every archive track still has its original) before it becomes `latest`.

You need: the VM from `docs/setup-day.md` with the day server running, and a Linux homeserver with systemd, rsync and python3 that can reach the VM over SSH.

Commands marked "on the VM" go into an SSH session on the VM, "on the homeserver" into one on the homeserver.

## 1. The nightly snapshot (on the VM)

Update the code first (as in `docs/setup-day.md`), so that `/opt/skimap-live/day/snapshot.py` exists:

```bash
sudo git -C /opt/skimap-src fetch --depth 1 origin main
sudo git -C /opt/skimap-src reset --hard FETCH_HEAD
sudo rsync -a --delete /opt/skimap-src/day/ /opt/skimap-live/day/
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

Accept the VM's host key once, then run the first pull by hand:

```bash
sudo ssh -i /etc/skimap-backup/id_ed25519 -o StrictHostKeyChecking=accept-new skimap-backup@live.siterkep.hu true
sudo systemctl daemon-reload
sudo systemctl start skimap-backup-pull.service
journalctl -u skimap-backup-pull -n 5 --no-pager
sudo systemctl enable --now skimap-backup-pull.timer
```

The `ssh ... true` line prints a refusal from rrsync. That is expected: it only records the host key. The journal should end with `backup ok: N uploads, ...`, and `/srv/skimap-backups/latest` should exist.

## Checking and restoring

- `systemctl list-timers 'skimap*'` shows the next run on either machine. A failed pull is retried every 30 minutes. A night the homeserver was off is pulled when it is back on.
- A pull fails on purpose if the snapshot is over 36 hours old, which means the VM timer stopped. It also fails if the database copy is damaged. In both cases `latest` keeps pointing at the last good copy.
- When a visitor deletes a day, it leaves the next snapshot. Older dated copies keep it until they expire, after `SKIMAP_BACKUP_KEEP` nights (30 by default).
- To restore, on the VM:
  1. Run `sudo systemctl stop skimap-day`.
  2. Copy `day.db` and `originals/` from a dated folder into `/var/lib/skimap-day/`, owned by `skimap`, mode 600.
  3. Delete any `day.db-wal` and `day.db-shm` files there.
  4. Run `sudo systemctl start skimap-day`.

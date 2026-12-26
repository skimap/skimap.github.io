#!/bin/bash
# Runs on the HOMESERVER: pulls the day server's nightly snapshot from the VM into a new dated
# folder, hard-linking files that did not change since the last copy (so each copy costs only
# what is new), checks it, then points "latest" at it and drops copies past the retention.
# Settings come from /etc/skimap-backup.env (see skimap-backup.env.example and docs/setup-backups.md).
set -euo pipefail

SRC="${SKIMAP_BACKUP_SOURCE:?set SKIMAP_BACKUP_SOURCE, e.g. skimap-backup@live.siterkep.hu:}"
DEST="${SKIMAP_BACKUP_DIR:-/srv/skimap-backups}"
PING="${SKIMAP_BACKUP_PING:-}"                # an address to call after a good copy; its service mails you when no call comes
REPORT_TOKEN="${SKIMAP_BACKUP_REPORT_TOKEN:-}"  # the day server's DAY_BACKUP_TOKEN: the owner then sees the copies in the app
REPORT_URL="${SKIMAP_BACKUP_REPORT_URL:-https://live.siterkep.hu/day/backup}"
KEEP="${SKIMAP_BACKUP_KEEP:-30}"              # dated copies to keep (never fewer than 3)
MAX_AGE_H="${SKIMAP_BACKUP_MAX_AGE_HOURS:-36}"  # refuse a snapshot older than this
STAMP="${SKIMAP_BACKUP_STAMP:-$(date -u +%Y-%m-%dT%H%MZ)}"
SSH_KEY="${SKIMAP_BACKUP_KEY:-/etc/skimap-backup/id_ed25519}"

mkdir -p "$DEST"
new="$DEST/.partial-$STAMP"
rm -rf "$new"
trap 'rm -rf "$new"' EXIT

opts=(-a --delete --chmod=D750,F640)
if [ -e "$DEST/latest" ]; then
    opts+=(--link-dest="$(readlink -f "$DEST/latest")")
fi
ssh_opt=()
if [[ "$SRC" == *:* ]]; then
    ssh_opt=(-e "ssh -i $SSH_KEY -o BatchMode=yes -o StrictHostKeyChecking=yes")
fi
case "$SRC" in */|*:) ;; *) SRC="$SRC/" ;; esac
rsync "${opts[@]}" "${ssh_opt[@]}" "$SRC" "$new/"
# rsync skips a file whose size and time look unchanged: compare the two small files by content
rsync -a --checksum --chmod=F640 "${ssh_opt[@]}" "${SRC}day.db" "${SRC}SNAPSHOT.json" "$new/"

python3 - "$new" "$MAX_AGE_H" <<'PY'
import json, os, sqlite3, sys, time
folder, max_age_h = sys.argv[1], float(sys.argv[2])
info = json.load(open(f"{folder}/SNAPSHOT.json"))
age_h = (time.time() - info["time"]) / 3600
if age_h > max_age_h:
    sys.exit(f"snapshot is {age_h:.0f} hours old (limit {max_age_h:.0f}): is skimap-day-snapshot.timer running on the VM?")
db = sqlite3.connect(f"file:{folder}/day.db?mode=ro", uri=True)
if db.execute("pragma integrity_check").fetchone()[0] != "ok":
    sys.exit("day.db failed SQLite's integrity check")
n = db.execute("select count(*) from uploads").fetchone()[0]
if n != info["uploads"]:
    sys.exit(f"day.db holds {n} uploads, SNAPSHOT.json says {info['uploads']}")
# every upload keeps its original GPX: one missing means the VM lost files, and this copy would drop them
missing = [u for (u,) in db.execute("select id from uploads") if not os.path.isfile(f"{folder}/originals/{u}.gpx.gz")]
if missing:
    sys.exit(f"{len(missing)} of {n} uploads have no original in this snapshot (first: {missing[0]}); "
             "check /var/lib/skimap-day/originals on the VM")
# archive tracks keep theirs too (older snapshots have no tracks table and skip this)
if db.execute("select 1 from sqlite_master where type='table' and name='tracks'").fetchone():
    lost = [o for (o,) in db.execute("select orig from tracks where source='archive'")
            if not os.path.isfile(f"{folder}/originals/{o}.gpx.gz")]
    if lost:
        sys.exit(f"{len(lost)} archive tracks have no original in this snapshot (first: {lost[0]}); "
                 "check /var/lib/skimap-day/originals on the VM")
print(f"backup ok: {info['uploads']} uploads, {info['parts']} parts, {info['originals']} originals")
PY

mv "$new" "$DEST/$STAMP"
trap - EXIT
ln -sfn "$STAMP" "$DEST/latest"

[ "$KEEP" -lt 3 ] && KEEP=3
mapfile -t copies < <(find "$DEST" -mindepth 1 -maxdepth 1 -type d -name '20*' -printf '%f\n' | sort)
drop=$(( ${#copies[@]} - KEEP ))
for ((i = 0; i < drop; i++)); do
    rm -rf "${DEST:?}/${copies[i]}"
done
if [ -n "$PING" ]; then
    curl -fsS -m 20 --retry 3 -o /dev/null "$PING" || echo "the backup is fine, but the alarm service did not answer" >&2
fi
if [ -n "$REPORT_TOKEN" ]; then
    # the names of the copies kept (they are their times), at most the newest 400; no other data
    names=$(find "$DEST" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' \
        | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{4}Z$' | sort | tail -n 400 | sed 's/.*/"&"/' | paste -sd, || true)
    # the token goes in through a pipe, so that it does not show in the list of processes
    printf 'Authorization: Bearer %s\n' "$REPORT_TOKEN" | curl -fsS -m 20 --retry 3 -o /dev/null -H @- \
        -H 'Content-Type: application/json' --data-raw "{\"copies\":[$names]}" "$REPORT_URL" \
        || echo "the backup is fine, but the site was not told about it" >&2
fi

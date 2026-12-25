#!/bin/bash
# On the VM: brings both servers to the newest main, checks that they answer, and goes back by itself if not.
#
#   sudo bash /opt/skimap-src/day/deploy/update.sh          update
#   sudo bash /opt/skimap-src/day/deploy/update.sh back     back to the version before the last update
#   sudo SKIMAP_REF=some-branch bash ...                    a branch in place of main: servers first, then the merge
#
# It copies only the live/ and day/ folders. Unit files and nginx are yours: it says when a unit file differs.
set -euo pipefail

SRC="${SKIMAP_SRC:-/opt/skimap-src}"
REF="${SKIMAP_REF:-main}"
APP="${SKIMAP_APP:-/opt/skimap-live}"
OLD="$APP/.previous"
UNITS="${SKIMAP_UNITS:-/etc/systemd/system}"

# puts live/, day/ and VERSION of folder $1 into folder $2
copy() {
    mkdir -p "$2"
    rsync -a --checksum --delete --exclude __pycache__ "$1/live/" "$2/live/"
    rsync -a --checksum --delete --exclude __pycache__ "$1/day/" "$2/day/"
    if [ -e "$1/VERSION" ]; then cp "$1/VERSION" "$2/VERSION"; else rm -f "$2/VERSION"; fi
}

# restarts both and waits up to 30 seconds for each to answer "ok"
restart() {
    systemctl restart skimap-live skimap-day
    local url answer
    for url in http://127.0.0.1:8787/health http://127.0.0.1:8788/day/health; do
        for _ in $(seq 30); do
            answer=$(curl -fsS -m 3 "$url" 2>/dev/null || true)
            [[ "$answer" == ok* ]] && break
            sleep 1
        done
        [[ "$answer" == ok* ]] || { echo "no answer from $url" >&2; return 1; }
        echo "$url: $answer"
    done
}

main() {
    if [ "${1:-}" = back ]; then
        [ -d "$OLD/day" ] || { echo "there is no earlier version in $OLD" >&2; exit 1; }
        copy "$OLD" "$APP"
        restart
        echo "Back on the earlier version."
        return
    fi
    git -C "$SRC" fetch --quiet --depth 1 origin "$REF"
    git -C "$SRC" reset --quiet --hard FETCH_HEAD
    git -C "$SRC" rev-parse --short=7 HEAD > "$SRC/VERSION"
    # an update run twice must not make the new version its own "earlier" one
    if ! cmp -s "$SRC/VERSION" "$APP/VERSION" && [ -d "$APP/day" ] && [ -d "$APP/live" ]; then
        copy "$APP" "$OLD"
    fi
    copy "$SRC" "$APP"
    if ! restart; then
        echo "The new version does not answer, going back. Why: journalctl -u skimap-day -u skimap-live -n 50" >&2
        if [ -d "$OLD/day" ]; then copy "$OLD" "$APP"; restart; fi
        exit 1
    fi
    local unit
    for unit in live/deploy/skimap-live.service day/deploy/skimap-day.service; do
        if ! cmp -s "$APP/$unit" "$UNITS/$(basename "$unit")"; then
            echo "Note: $UNITS/$(basename "$unit") is not the one in the repository. If you have not changed it yourself:"
            echo "  sudo cp $APP/$unit $UNITS/ && sudo systemctl daemon-reload && sudo systemctl restart $(basename "$unit" .service)"
        fi
    done
    echo "Updated to $(cat "$APP/VERSION") ($REF)."
}

main "$@"
exit

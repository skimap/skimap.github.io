#!/bin/bash
# On the VM: our own copy of Open-Meteo, the weather service of the sun view (docs/setup-weather.md).
#
#   sudo bash /opt/skimap-src/live/deploy/weather.sh install   install it, or bring it to the version named below; then compare
#   sudo bash /opt/skimap-src/live/deploy/weather.sh compare   compare its forecasts with the public service's
#   sudo bash /opt/skimap-src/live/deploy/weather.sh on        our server asks it first, and the free service when it fails
#   sudo bash /opt/skimap-src/live/deploy/weather.sh alone     our server never asks the free service (once the site earns money)
#   sudo bash /opt/skimap-src/live/deploy/weather.sh off       our server asks the free service, as before
#   sudo bash /opt/skimap-src/live/deploy/weather.sh remove    off, then delete it with everything it keeps
#
# It touches nothing but its own container, its own Docker volume and one file beside the live server's unit file.
set -euo pipefail

# Version 1.10.1. To change it: the new tag's digest, then install and compare.
IMAGE="ghcr.io/open-meteo/open-meteo@sha256:580d1da37525a0878fc9a9e6188c75a96523f109d1834886ff7d94e6f56b5d54"
NAME=skimap-weather
PORT="${SKIMAP_WEATHER_PORT:-8789}"
URL="http://127.0.0.1:$PORT"
DATA="${SKIMAP_WEATHER_DATA:-https://openmeteo.s3.amazonaws.com/data/}"  # Open-Meteo's public files
CACHE_GB=5     # the disk it takes at once and never exceeds
NEEDS_GB=8     # that, and the program
SRC="${SKIMAP_SRC:-/opt/skimap-src}"
DROPIN="${SKIMAP_UNITS:-/etc/systemd/system}/skimap-live.service.d/weather.conf"

answers() {
    curl -fsS -m 60 "$URL/v1/forecast?latitude=47.2&longitude=12.7&elevation=1800&hourly=temperature_2m,cloud_cover_low,cloud_cover_mid,snowfall" 2>/dev/null \
        | grep -q '"hourly":{"time"'
}

compare() {
    echo "Comparing with the public service:"
    if (cd "$SRC" && python3 -B -m live.weather_check "$URL"); then
        echo "The forecasts are the same. Next: sudo bash $SRC/live/deploy/weather.sh on"
    else
        echo "Not every place agrees. A new forecast may have just come out: run this again in 15 minutes: sudo bash $SRC/live/deploy/weather.sh compare" >&2
        return 1
    fi
}

install() {
    command -v docker >/dev/null || { echo "Docker is not installed" >&2; exit 1; }
    local free
    if ! docker container inspect "$NAME" >/dev/null 2>&1; then
        free=$(df -BG --output=avail "$(docker info --format '{{.DockerRootDir}}')" | tail -1 | tr -dc 0-9)
        [ "$free" -ge "$NEEDS_GB" ] || { echo "Only $free GB of disk is free, it needs $NEEDS_GB" >&2; exit 1; }
        if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
            echo "Something else uses port $PORT already" >&2; exit 1
        fi
    fi
    docker pull --quiet "$IMAGE"
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    # Only this machine reaches it. Beside the day server it gets at most one core and 1 GB, and the last turn at both.
    docker run -d --name "$NAME" --restart unless-stopped \
        -p "127.0.0.1:$PORT:8080" \
        --cpus 1 --cpu-shares 128 --memory 1g --memory-swap 1g --oom-score-adj 500 --pids-limit 200 \
        --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
        --log-opt max-size=5m --log-opt max-file=2 \
        -v "$NAME:/app/data" \
        -e REMOTE_DATA_DIRECTORY="$DATA" -e CACHE_SIZE="${CACHE_GB}GB" \
        "$IMAGE" >/dev/null
    echo "Started. The first forecast takes up to a minute or two."
    for _ in $(seq 60); do
        if answers; then
            docker stats --no-stream --format 'It answers. Memory: {{.MemUsage}}' "$NAME"
            compare
            return
        fi
        sleep 3
    done
    echo "It does not answer. Why: docker logs --tail 50 $NAME" >&2
    exit 1
}

# writes the live server's settings from the lines given, or takes them away, and restarts it
settings() {
    if [ $# -gt 0 ]; then
        mkdir -p "$(dirname "$DROPIN")"
        { echo "[Service]"; printf 'Environment=%s\n' "$@"; } > "$DROPIN"
    else
        rm -f "$DROPIN"
    fi
    systemctl daemon-reload
    systemctl restart skimap-live
    local want="ok*weather ok*" answer=""
    [ $# -gt 0 ] || want="ok*"
    for _ in $(seq 90); do
        answer=$(curl -fsS -m 3 http://127.0.0.1:8787/health 2>/dev/null || true)
        # shellcheck disable=SC2053
        [[ "$answer" == $want ]] && { echo "The live server says: $answer"; return; }
        sleep 1
    done
    echo "The live server says: ${answer:-nothing}. Back to the free service: sudo bash $SRC/live/deploy/weather.sh off" >&2
    exit 1
}

case "${1:-}" in
    install) install ;;
    compare) compare ;;
    on|alone)
        grep -q WEATHER_URL "${SKIMAP_APP:-/opt/skimap-live}/live/server.py" || { echo "Update the servers first: docs/operations.md" >&2; exit 1; }
        answers || { echo "Our own copy does not answer. First: sudo bash $SRC/live/deploy/weather.sh install" >&2; exit 1; }
        if [ "$1" = on ]; then settings "WEATHER_URL=$URL"; else settings "WEATHER_URL=$URL" "WEATHER_FREE=off"; fi ;;
    off) settings ;;
    remove)
        settings
        docker rm -f "$NAME" >/dev/null
        docker volume rm "$NAME" >/dev/null
        docker image rm "$IMAGE" >/dev/null
        echo "Removed." ;;
    *) sed -n '2,11s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac

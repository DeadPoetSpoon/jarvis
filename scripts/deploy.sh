#!/bin/sh
# Prepare and verify an offline database before switching the bind mount.
set -eu
umask 077
: "${JARVIS_OWNER:?set the Tailscale login}"
: "${JARVIS_ORIGIN:?set the Tailscale HTTPS origin}"
image=${1:-ghcr.io/deadpoetspoon/jarvis:latest}
base="$HOME/jarvis"
scripts=$(cd "$(dirname "$0")" && pwd)
data="$base/data"
svc=svc:jarvis
sudo -n true
mkdir -p "$base/migration-backups"
exec 9>"$base/.deploy.lock"
flock -n 9
snapshot=$(mktemp -d "$base/migration-backups/$(date +%Y%m%d-%H%M%S)-XXXX")
stage="$snapshot/stage"
echo "Deployment checkpoint $snapshot"
if [ "${JARVIS_LOCAL_IMAGE:-0}" != 1 ]; then docker pull "$image"; fi
docker image inspect "$image" >/dev/null
docker network inspect jarvis-private >/dev/null
! docker container inspect jarvis-previous >/dev/null 2>&1 || { echo 'Resolve jarvis-previous first'; exit 1; }
test ! -L "$data"
prev=0
old="$data"
if docker container inspect jarvis >/dev/null 2>&1; then
    test "$(docker inspect --format '{{index .Config.Labels "jarvis.self"}}' jarvis)" = 1
    old=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Source}}{{end}}{{end}}' jarvis)
    if [ "$old" != "$data" ]; then
        test "$old" = "$(docker volume inspect jarvis-data --format '{{.Mountpoint}}')"
        test ! -e "$data"
    fi
    docker inspect -f '{{.Config.Image}} {{.Image}} {{range .Mounts}}{{.Source}} {{end}}' jarvis > "$snapshot/previous.txt"
    prev=1
fi
copy_db(){
    mkdir -p "$1"
    if sudo -n test -f "$old/jarvis.db"; then
        sudo -n python3 "$scripts/snapshot.py" "$old/jarvis.db" "$1/jarvis.db" > "$1/counts.json"
        if sudo -n test -d "$old/backups"; then sudo -n cp -a "$old/backups" "$1/"; fi
    elif [ "$prev" = 1 ]; then echo 'Existing database missing'; exit 1; fi
    sudo -n chown -R 10001:10001 "$1"
    sudo -n chmod 700 "$1"
}
prepare(){
    docker run --rm --network none --mount "type=bind,src=$1,dst=/app/data" "$image" migrate
    if [ -n "${YUVOMI_UID:-}" ]; then
        sudo -n python3 "$scripts/import-yuvomi.py" "$1/jarvis.db" --uid "$YUVOMI_UID" --commit
    fi
    sudo -n python3 "$scripts/snapshot.py" "$1/jarvis.db"
    if sudo -n test -f "$1/counts.json"; then
        sudo -n python3 "$scripts/snapshot.py" "$1/jarvis.db" | sudo -n python3 -c 'import json, sys
before=json.load(open(sys.argv[1]))
after=json.load(sys.stdin)
for table, rows in before.items():
    if after.get(table,-1)<rows: raise RuntimeError("Missing records in "+table)' "$1/counts.json"
    fi
    sudo -n chown -R 10001:10001 "$1"
    sudo -n chmod 600 "$1/jarvis.db"
    sudo -n setfacl -Rm "u:$(id -u):rwX" "$1"
    sudo -n setfacl -m "d:u:$(id -u):rwx" "$1"
}
copy_db "$snapshot/trial"
prepare "$snapshot/trial" > "$snapshot/trial-report"
cat "$snapshot/trial-report"
if [ "${JARVIS_TRIAL_ONLY:-0}" = 1 ]; then exit 0; fi
paused=0
stopped=0
renamed=0
swapped=0
created=0
ready(){
    for i in $(seq 1 30); do
        if curl -fsS --max-time 3 http://127.0.0.1:3100/healthz >/dev/null 2>&1; then return 0; fi
        sleep 1
    done
    return 1
}
release_port(){
    for i in $(seq 1 30); do
        if [ -z "$(ss -ltnH 'sport = :3100')" ]; then return 0; fi
        sleep 1
    done
    return 1
}
advertise(){
    if [ "$paused" = 1 ]; then
        sudo -n tailscale serve advertise "$svc"
        sudo -n tailscale debug prefs | python3 -c 'import sys,json;assert "svc:jarvis" in json.load(sys.stdin)["AdvertiseServices"]'
    fi
}
rollback(){
    trap - EXIT INT TERM
    echo 'Deployment failed. Restoring previous data and image.'
    if [ "$created" = 1 ] && docker container inspect jarvis >/dev/null 2>&1; then docker rm -f jarvis; fi
    if [ "$swapped" = 1 ]; then mv "$data" "$snapshot/rejected"; fi
    if [ -d "$snapshot/old-data" ]; then mv "$snapshot/old-data" "$data"; fi
    if [ "$renamed" = 1 ]; then docker rename jarvis-previous jarvis; fi
    if [ "$stopped" = 1 ]; then docker start jarvis; fi
    if [ "$prev" = 1 ] && ready; then advertise; fi
    exit 1
}
trap rollback EXIT
trap 'exit 1' INT TERM
if [ "$prev" = 1 ]; then
    running=$(sudo -n tailscale debug prefs | python3 -c 'import sys,json;print(int("svc:jarvis" in (json.load(sys.stdin).get("AdvertiseServices") or [])))')
    if [ "$running" = 1 ]; then
        sudo -n tailscale serve get-config --all | python3 -c 'import json,sys;assert json.load(sys.stdin)["services"]["svc:jarvis"]["endpoints"]["tcp:443"]=="http://127.0.0.1:3100"'
        sudo -n tailscale serve drain "$svc"
        paused=1
    fi
    docker stop jarvis
    stopped=1
    release_port
    docker rename jarvis jarvis-previous
    renamed=1
fi
copy_db "$stage"
if sudo -n test -f "$stage/jarvis.db"; then sudo -n cp "$stage/jarvis.db" "$snapshot/pre-upgrade.db"; fi
prepare "$stage" > "$snapshot/final-report"
cat "$snapshot/final-report"
if [ -d "$data" ]; then mv "$data" "$snapshot/old-data"; fi
mv "$stage" "$data"
swapped=1
created=1
docker run -d --name jarvis --label jarvis.self=1 --restart unless-stopped \
    --network jarvis-private --ip 172.29.51.2 --add-host host.docker.internal:172.29.51.1 \
    -p 127.0.0.1:3100:3100 --cap-drop ALL --security-opt no-new-privileges \
    -e JARVIS_OWNER="$JARVIS_OWNER" -e JARVIS_ORIGIN="$JARVIS_ORIGIN" \
    -e JARVIS_FNINE_ORIGIN="${JARVIS_FNINE_ORIGIN:-}" \
    -e JARVIS_PROXY_IP=172.29.51.1 -e JARVIS_SSH="$(id -un)@host.docker.internal" \
    --mount type=bind,src=/etc/jarvis/key,dst=/run/jarvis/key,readonly \
    --mount type=bind,src=/etc/jarvis/known_hosts,dst=/run/jarvis/known_hosts,readonly \
    --mount "type=bind,src=$data,dst=/app/data" "$image"
ready
# Also wait for Docker's own probe when the image supplies one.
if [ "$(docker inspect -f '{{if .State.Health}}yes{{end}}' jarvis)" = yes ]; then
    for i in $(seq 1 40); do
        if [ "$(docker inspect -f '{{.State.Health.Status}}' jarvis)" = healthy ]; then break; fi
        sleep 1
    done
    test "$(docker inspect -f '{{.State.Health.Status}}' jarvis)" = healthy
fi
for path in / /api/v1/finance/overview /api/v1/planner; do
    curl -fsS --max-time 15 -H "Host: ${JARVIS_ORIGIN#https://}" -H "Tailscale-User-Login: $JARVIS_OWNER" "http://127.0.0.1:3100$path" >/dev/null
done
advertise
trap - EXIT INT TERM
if [ "$renamed" = 1 ]; then docker rm jarvis-previous; fi
echo 'Jarvis is ready'

#!/bin/sh
# Deploy an explicit image version. Existing Serve paths are left alone.
set -eu
: "${JARVIS_OWNER:?set the Tailscale login}"
: "${JARVIS_ORIGIN:?set the Tailscale HTTPS origin}"
image=${1:-ghcr.io/deadpoetspoon/jarvis:latest}
if [ "${JARVIS_LOCAL_IMAGE:-0}" != 1 ]; then docker pull "$image"; fi
docker image inspect "$image" >/dev/null
docker network inspect jarvis-private >/dev/null
if docker container inspect jarvis >/dev/null 2>&1; then
    test "$(docker inspect --format '{{index .Config.Labels "jarvis.self"}}' jarvis)" = 1
    docker stop jarvis
    docker rename jarvis jarvis-previous || { docker start jarvis; exit 1; }
    previous=1
else
    previous=0
fi
restore(){
    if [ "$(docker inspect --format '{{index .Config.Labels "jarvis.self"}}' jarvis 2>/dev/null || true)" = 1 ]; then
        docker rm -f jarvis
    fi
    if [ "$previous" = 1 ]; then docker rename jarvis-previous jarvis; docker start jarvis; fi
}
trap restore EXIT
docker run -d --name jarvis --label jarvis.self=1 --restart unless-stopped \
    --network jarvis-private --ip 172.29.51.2 --add-host host.docker.internal:172.29.51.1 \
    -p 127.0.0.1:3100:3100 --cap-drop ALL --security-opt no-new-privileges \
    -e JARVIS_OWNER="$JARVIS_OWNER" -e JARVIS_ORIGIN="$JARVIS_ORIGIN" \
    -e JARVIS_PROXY_IP=172.29.51.1 -e JARVIS_SSH="$(id -un)@host.docker.internal" \
    --mount type=bind,src=/etc/jarvis/key,dst=/run/jarvis/key,readonly \
    --mount type=bind,src=/etc/jarvis/known_hosts,dst=/run/jarvis/known_hosts,readonly \
    -v jarvis-data:/app/data "$image"
for i in $(seq 1 25); do
    if curl -fsS http://127.0.0.1:3100/healthz >/dev/null; then
        trap - EXIT
        if [ "$previous" = 1 ]; then docker rm jarvis-previous; fi
        exit 0
    fi
    sleep 1
done
docker logs --tail 20 jarvis
exit 1

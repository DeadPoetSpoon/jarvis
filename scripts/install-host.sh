#!/bin/sh
# Run as the normal Docker user on the Raspberry Pi.
set -eu
cd "$(dirname "$0")"
umask 077
sudo install -m 755 jarvis-host /usr/local/bin/jarvis-host
mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
touch "$HOME/.ssh/authorized_keys"
chmod 600 "$HOME/.ssh/authorized_keys"
if ! docker network inspect jarvis-private >/dev/null 2>&1; then
  docker network create --subnet=172.29.51.0/24 --gateway=172.29.51.1 jarvis-private
fi
test "$(docker network inspect jarvis-private --format '{{(index .IPAM.Config 0).Gateway}}')" = 172.29.51.1
sudo install -d -o root -g root -m 700 /etc/jarvis
if ! sudo test -f /etc/jarvis/key; then
  sudo ssh-keygen -t ed25519 -N '' -C jarvis-runtime -f /etc/jarvis/key
fi
sudo chown 10001:10001 /etc/jarvis/key
sudo chmod 400 /etc/jarvis/key
printf 'host.docker.internal %s\n' "$(cat /etc/ssh/ssh_host_ed25519_key.pub)" | sudo tee /etc/jarvis/known_hosts >/dev/null
sudo chmod 444 /etc/jarvis/known_hosts
pub=$(sudo cat /etc/jarvis/key.pub)
line="restrict,from=\"172.29.51.2\",command=\"/usr/local/bin/jarvis-host\" $pub"
grep -qxF "$line" "$HOME/.ssh/authorized_keys" || printf '\n%s\n' "$line" >> "$HOME/.ssh/authorized_keys"
echo 'Runtime key installed.'

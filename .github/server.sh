#!/usr/bin/env bash
# Sends one command of prod/receive.sh to the server, with stdin. Needs SSH_HOST (its address), SSH_KEY and
# SSH_HOST_KEY (/etc/ssh/ssh_host_ed25519_key.pub on the server), which stay in files, out of the process list.
set -euo pipefail
umask 077
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
echo "$SSH_KEY" > "$tmp/key"
echo "rydkro $SSH_HOST_KEY" > "$tmp/known"
cat > "$tmp/config" <<END
Host rydkro
  HostName $SSH_HOST
  User ubuntu
  IdentityFile $tmp/key
  IdentitiesOnly yes
  HostKeyAlias rydkro
  UserKnownHostsFile $tmp/known
  StrictHostKeyChecking yes
  BatchMode yes
  ConnectTimeout 30
  ServerAliveInterval 30
END
ssh -F "$tmp/config" rydkro "$1"

#!/usr/bin/env bash
# Builds and starts the production containers with made-up keys, signs in over HTTPS and restores a backup.
# GitHub runs this on every push. It needs Docker and free ports 80, 443 and 8787.
set -euo pipefail
cd "$(dirname "$0")/../prod"
[ ! -e .env ] || { echo "prod/.env exists, so this looks like a real server."; exit 1; }

key=made-up-value-for-tests-only-00000
tmp=$(mktemp -d)
sed -E "s/^([A-Z_]+)=\$/\1=$key/; s/^DOMAIN=.*/DOMAIN=localhost/; s/^SUPPORT_EMAIL=.*/SUPPORT_EMAIL=help@example.com/
  s#^SMS_RELAY_URL=.*#SMS_RELAY_URL=https://sms.example#" .env.example > "$tmp/env"
export BACKUP_USER="$(id -u):$(id -g)"
dc() { docker compose -p rydkro-test --env-file "$tmp/env" -f compose.yaml "$@"; }
trap 'code=$?; [ $code = 0 ] || dc logs --tail 40; dc down -v; exit $code' EXIT
call() { # path, body
  curl -ksf -m 10 -H "Authorization: Bearer ${token:-}" --json "$2" "https://localhost/api/$1"
}
pick() { python3 -c "import json, sys; v = json.load(sys.stdin); print($1)"; }
sign_in() { # once the server is up
  curl -ksf -m 10 --retry 60 --retry-delay 2 --retry-all-errors https://localhost/api/status >/dev/null
  token=$(call session "{\"mode\":\"admin\",\"key\":\"$key\"}" | pick 'v["token"]')
}
zones() { call action '{"op":"snapshot"}' | pick 'len(v["settings"]["zones"])'; }
add_zone() { # revision
  call action "{\"op\":\"zone\",\"revision\":$1,\"zone\":{\"id\":\"\",\"name\":\"Zone $1\",\"lat\":29.137,\"lng\":75.73,\"radius\":8.0,
    \"enabled\":true,\"prices\":[[12,120,800],[18,180,1200],[26,300,2000]],\"periods\":[]}}" >/dev/null
}

mkdir -p ../backups
dc build
dc up -d
sign_in
curl -ks https://localhost/privacy | grep -q help@example.com
add_zone 0
echo "The site, HTTPS and the database work"

touch "$tmp/before"
dc restart backup
for _ in $(seq 60); do
  file=$(find ../backups -name 'sandbox-day-*.sql.gz' -newer "$tmp/before")
  [ -z "$file" ] || break
  sleep 1
done
[ -n "$file" ] || { echo "No daily backup appeared."; exit 1; }
add_zone 1
[ "$(zones)" = 2 ]
dc stop api
gunzip < "$file" | dc exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot rydkro'
dc start api
sign_in
[ "$(zones)" = 1 ] || { echo "The backup did not restore."; exit 1; }
echo "The daily backup restores"

#!/usr/bin/env bash
# Builds and starts the production containers with made-up keys and without Cashfree, signs in and restores a backup.
# With LocalStack running (lstk start) it restores from the copy in S3 instead of the local file.
# GitHub runs this on every push. It needs Docker and free port 8787.
set -euo pipefail
cd "$(dirname "$0")/../prod"
[ ! -e .env ] || { echo "prod/.env exists, so this looks like a real server."; exit 1; }

key=made-up-value-for-tests-only-00000
tmp=$(mktemp -d)
sed -E "s/^([A-Z_]+)=\$/\1=$key/; s/^SUPPORT_EMAIL=.*/SUPPORT_EMAIL=help@example.com/
  s/^(CASHFREE_ID|CASHFREE_SECRET)=.*/\1=/
  s#^SMS_RELAY_URL=.*#SMS_RELAY_URL=https://sms.example#" .env.example > "$tmp/env"
export BACKUP_USER="$(id -u):$(id -g)"
s3=
if [ -n "$(docker ps -q -f name=^localstack-aws$)" ]; then
  s3="docker run --rm -i --network host -e AWS_ACCESS_KEY_ID=test -e AWS_SECRET_ACCESS_KEY=test -e AWS_REGION=ap-south-1
    -e AWS_ENDPOINT_URL=http://127.0.0.1:4566 amazon/aws-cli:2.44.8 s3"
  export COMPOSE_PROFILES=offsite
fi
echo "services: {offsite: {network_mode: host, environment: {AWS_ENDPOINT_URL: 'http://127.0.0.1:4566'}}}" > "$tmp/s3.yaml"
dc() { docker compose -p rydkro-test --env-file "$tmp/env" -f compose.yaml -f "$tmp/s3.yaml" "$@"; }
trap 'code=$?; [ $code = 0 ] || dc logs --tail 40; dc down -v; exit $code' EXIT
call() { # path, body
  curl -sf -m 10 -H "Authorization: Bearer ${token:-}" --json "$2" "http://127.0.0.1:8787/api/$1"
}
pick() { python3 -c "import json, sys; v = json.load(sys.stdin); print($1)"; }
sign_in() { # once the server is up
  curl -sf -m 10 --retry 60 --retry-delay 2 --retry-all-errors http://127.0.0.1:8787/api/status >/dev/null
  token=$(call session "{\"mode\":\"admin\",\"key\":\"$key\"}" | pick 'v["token"]')
}
zones() { call action '{"op":"snapshot"}' | pick 'len(v["settings"]["zones"])'; }
add_zone() { # revision
  call action "{\"op\":\"zone\",\"revision\":$1,\"zone\":{\"id\":\"\",\"name\":\"Zone $1\",\"lat\":29.137,\"lng\":75.73,\"radius\":8.0,
    \"enabled\":true,\"prices\":[[12,120,800],[18,180,1200],[26,300,2000]],\"parcel\":[15,22,32],\"periods\":[]}}" >/dev/null
}

mkdir -p ../backups
if [ -n "$s3" ]; then
  $s3 rb --force "s3://$key" >/dev/null 2>&1 || true
  $s3 mb "s3://$key"
fi
docker network inspect rydkro-ota >/dev/null 2>&1 || docker network create rydkro-ota >/dev/null
dc build
# No tunnel: it needs a real Cloudflare token
dc up -d --scale tunnel=0
sign_in
curl -s http://127.0.0.1:8787/privacy | grep -q help@example.com
add_zone 0
echo "The site and the database work"

touch "$tmp/before"
dc restart backup
for _ in $(seq 60); do
  file=$(find ../backups -name 'sandbox-day-*.sql.gz' -newer "$tmp/before")
  [ -z "$file" ] || break
  sleep 1
done
[ -n "$file" ] || { echo "No daily backup appeared."; exit 1; }
if [ -n "$s3" ]; then
  dc restart offsite # Copies now instead of within 10 minutes
  for _ in $(seq 30); do
    $s3 cp "s3://$key/${file##*/}" - > "$tmp/copy" 2>/dev/null && cmp -s "$file" "$tmp/copy" && break
    sleep 1
  done
  cmp "$file" "$tmp/copy"
  file="$tmp/copy"
fi
add_zone 1
[ "$(zones)" = 2 ]
dc stop api
gunzip < "$file" | dc exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot rydkro'
dc start api
sign_in
[ "$(zones)" = 1 ] || { echo "The backup did not restore."; exit 1; }
if [ -n "$s3" ]; then echo "The daily backup restores from S3"; else echo "The daily backup restores. S3 was skipped: LocalStack is not running"; fi

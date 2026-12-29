#!/usr/bin/env bash
# A release that does not start goes back to the last version that answered. Uses stand-ins for Docker and the network.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/prod" "$tmp/bin"
cp prod/start.sh "$tmp/prod/" # Never the real prod/.env
# The files now and latest hold the version that is running and the one last built, previous the one kept
cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "${COMPOSE_PROFILES:-}: $*" >> "$STATE/calls"
echo "$CASHFREE_MODE $SMS_RELAY_URL" > "$STATE/mode"
case "$*" in
  *"ps -q --status running api") if [ -f "$STATE/now" ]; then echo apiid; fi ;;
  "inspect "*) cat "$STATE/now" ;;
  "image inspect "*:latest) [ -f "$STATE/latest" ] ;;
  "image inspect "*) [ -f "$STATE/previous" ] ;;
  "tag "*:previous\ *) cp "$STATE/previous" "$STATE/latest" ;;
  "tag "*:previous) echo "$2" > "$STATE/previous" ;;
  *" build") [ "$FAIL" != build ] && echo new > "$STATE/latest" ;;
  *" up -d") [ "$FAIL" != up ] && cp "$STATE/latest" "$STATE/now" ;;
  *" up -d --no-build api") cp "$STATE/latest" "$STATE/now" ;;
  *" logs "*) echo "API LOG" ;;
  *" run "*) [ "$FAIL" != s3 ] ;;
esac
STUB
cat > "$tmp/bin/curl" <<'STUB'
#!/usr/bin/env bash
echo "$*" >> "$STATE/asked"
case "$*" in
  *cashfree*) cat >/dev/null; echo 404 ;;
  *googleapis*) cat >/dev/null; echo '{}' ;;
  *127.0.0.1*) [[ " $HEALTHY " == *" $(cat "$STATE/now") "* ]] && echo '{"demo":false}' ;;
  *) [ "$FAIL" != public ] && echo '{"demo":false}' ;;
esac
STUB
printf '#!/bin/sh\n' | tee "$tmp/bin/getent" > "$tmp/bin/sleep"
chmod +x "$tmp/bin/"*

release() { # mode, running version or -, kept version or -, healthy versions, what fails
  export STATE="$tmp/state" HEALTHY=$4 FAIL=${5:-}
  rm -rf "$STATE"; mkdir "$STATE"
  [ "$2" = - ] || echo "$2" > "$STATE/now"
  [ "$3" = - ] || echo "$3" > "$STATE/previous"
  [ -z "${loaded:-}" ] || echo "$loaded" > "$STATE/latest"
  local secret=0123456789abcdef0123456789abcdef
  printf '%s\n' MYSQL_PASSWORD=$secret MYSQL_ROOT_PASSWORD=$secret MONGO_PASSWORD=$secret ADMIN_TOKEN=$secret \
    DOMAIN=api.example.com TUNNEL_TOKEN=t CASHFREE_MODE="$1" CASHFREE_ID=i CASHFREE_SECRET=s GOOGLE_SERVER_KEY=g \
    SMS_RELAY_URL=https://sms.example.com SMS_RELAY_TOKEN=t COMPANY_NAME=Name COMPANY_ADDRESS=Address \
    COMPANY_CIN=c GRIEVANCE_OFFICER=Officer SUPPORT_EMAIL=a@example.com SUPPORT_PHONE=+919876543210 ${extra[@]+"${extra[@]}"} > "$tmp/prod/.env"
  local flag=(${args[@]+"${args[@]}"})
  [ "$1" = live ] && flag+=(--live)
  code=0
  PATH="$tmp/bin:$PATH" bash "$tmp/prod/start.sh" ${flag[@]+"${flag[@]}"} > "$STATE/out" 2>&1 || code=$?
}
fail() { echo "FAILED: $1"; cat "$STATE/out" "$STATE/calls"; exit 1; }
exits() { [ $code = "$1" ] || fail "exit $code, not $1"; }
says() { grep -qF -- "$1" "$STATE/out" || fail "no message: $1"; }
called() { grep -qF -- "$1" "$STATE/calls" || fail "no docker call: $1"; }
never() { ! grep -qF -- "$1" "$STATE/calls" || fail "unwanted docker call: $1"; }
holds() { [ "$(cat "$STATE/$1")" = "$2" ] || fail "$1 is not $2"; }
back="tag rydkro-sandbox-api:previous rydkro-sandbox-api:latest"

release sandbox old - "old new"
exits 0; says "is running at https://api.example.com"; holds now new
called "tag old rydkro-sandbox-api:previous"; never --no-build

release sandbox old - old
exits 1; says "API LOG"; says "the previous version is running again. The database was not touched"; holds now old
called "$back"; called "up -d --no-build api"

release sandbox old - "old new" up
exits 1; says "the previous version is running again"; holds now old
called "$back"; called "up -d --no-build api"

release sandbox broken older older
exits 1; says "the previous version is running again"; holds now older; holds previous older
never "tag broken"

release sandbox broken older ""
exits 1; says "going back failed too"; called "up -d --no-build api"

release sandbox - - ""
exits 1; says "no earlier version to go back to"; never --no-build

release live - - ""
exits 1; says "no earlier version to go back to"; never --no-build
called "-p rydkro-sandbox -f compose.yaml --profile offsite down"; called "image inspect rydkro-live-api:previous"

release sandbox old - "old new" build
[ $code != 0 ] || fail "a failed build must fail"; holds now old; never "up -d"

release sandbox old - "old new" public
exits 1; says "Running, but https://api.example.com does not answer"; holds now new; never --no-build

# An image built elsewhere is started as it is, and a bad one goes back too
args=(--no-build)
release sandbox old - "old new"
exits 1; says "There is no image rydkro-sandbox-api here"; holds now old; never "up -d"

loaded=new
release sandbox old - "old new"
exits 0; holds now new; called "tag old rydkro-sandbox-api:previous"; never "compose.yaml build"

release sandbox old - old
exits 1; says "the previous version is running again"; holds now old; called "$back"

# The start script and the daily backup must give the same day the same name, also on a server in UTC
printf '#!/bin/sh\necho "${TZ:-UTC}"\n' > "$tmp/bin/date"; chmod +x "$tmp/bin/date"
args=(--backup)
release sandbox old - old
exits 0; says "backups/sandbox-day-IST-5:30.sql.gz"
rm "$tmp/bin/date"
args=() loaded=

release sandbox old - "old new"
never "offsite: "; called "--profile offsite rm -sf offsite" # No bucket, no copying

extra=(BACKUP_BUCKET=b)
release sandbox old - "old new"
exits 1; says "BACKUP_KEY_ID is empty"; holds now old

extra=(BACKUP_BUCKET=b BACKUP_KEY_ID=i BACKUP_KEY_SECRET=s)
release sandbox old - "old new" s3
exits 1; says "Cannot write to the S3 bucket"; holds now old

release sandbox old - "old new"
exits 0; holds now new
called "offsite: compose -p rydkro-sandbox -f compose.yaml up -d"; never "rm -sf offsite"

extra=(SMS_RELAY_URL= SMS_RELAY_TOKEN=)
release sandbox old - "old new"
exits 0; holds now new; says "anybody can sign in as any number"

release live old - "old new"
exits 1; says "SMS_RELAY_URL is empty"; says "SMS_RELAY_TOKEN is empty"; holds now old

# The shell's own variables must not turn a live server into one that shows codes
extra=()
CASHFREE_MODE=sandbox SMS_RELAY_URL='' release live old - "old new"
exits 0; holds mode "live https://sms.example.com"

for key in SMS_RELAY_URL SMS_RELAY_TOKEN; do
  extra=($key=)
  release sandbox old - "old new"
  exits 1; says "$key is empty"; holds now old
done

# Without Cashfree riders pay by hand, but one key alone is a mistake
extra=(CASHFREE_ID= CASHFREE_SECRET=)
for mode in sandbox live; do
  release $mode old - "old new"
  exits 0; holds now new; says "riders pay the pass by hand"; ! grep -q cashfree "$STATE/asked" || fail "Cashfree was asked"
done
for key in CASHFREE_ID CASHFREE_SECRET; do
  extra=($key=)
  release sandbox old - "old new"
  exits 1; says "$key is empty"; holds now old
done

echo "Rollback passed"

#!/usr/bin/env bash
# Runs Rydkro on a server behind Cloudflare: checks prod/.env, saves the database, builds and starts.
#   --check   only check the settings
#   --backup  only save the database
#   --no-build  start the image that was built elsewhere and loaded here, because building needs 900 MB of memory
#   --live    needed as well once CASHFREE_MODE=live, because real money then moves
# If the new API does not start, the last one that answered is put back. The database is never restored.
set -euo pipefail
cd "$(dirname "$0")"
check=0 save=0 live=0 build=1
for arg in "$@"; do
  case $arg in
    --check) check=1 ;;
    --backup) save=1 ;;
    --live) live=1 ;;
    --no-build) build=0 ;;
    *) echo "Unknown option $arg"; exit 2 ;;
  esac
done

if [ ! -f .env ]; then
  (umask 077; while IFS= read -r line; do
    case $line in
      MYSQL_PASSWORD=|MYSQL_ROOT_PASSWORD=|MONGO_PASSWORD=|ADMIN_TOKEN=) echo "$line$(openssl rand -hex 24)" ;;
      *) echo "$line" ;;
    esac
  done < .env.example > .env)
  echo "Created prod/.env with new passwords. Fill in the empty values, then run this again."
  exit 1
fi
chmod 600 .env
get() { sed -n "s/^$1=//p" .env | tail -1; }
mode=$(get CASHFREE_MODE)
export BACKUP_USER="$(id -u):$(id -g)" # The daily backup writes files this account can copy
dc() { docker compose -p "rydkro-$mode" -f compose.yaml "$@"; }
backup() {
  local file
  # Indian time, like the daily backup, or a server on UTC would give the same day another name
  file="../backups/$mode-day-$(TZ=IST-5:30 date +%d).sql.gz"
  (umask 077; mkdir -p ../backups &&
    dc exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction rydkro' | gzip > "$file.part") ||
    { echo "The backup failed, so nothing was changed."; exit 1; }
  mv "$file.part" "$file"
  echo "Saved the database to ${file#../}.$([ -n "$(dc --profile offsite ps -q --status running offsite)" ] || echo " Copy it off this server.")"
}

offsite=
if [ -n "$(get BACKUP_BUCKET)" ]; then
  offsite="BACKUP_BUCKET BACKUP_KEY_ID BACKUP_KEY_SECRET"
  export COMPOSE_PROFILES=offsite
fi
bad=0
no() { echo "  FIX  $1"; bad=1; }
[ "$mode" = sandbox ] || [ "$mode" = live ] || { no "CASHFREE_MODE must be sandbox or live"; exit 1; }
# Compose prefers the shell's variables, so give it exactly what is checked here
export CASHFREE_MODE="$mode" CASHFREE_ID="$(get CASHFREE_ID)" CASHFREE_SECRET="$(get CASHFREE_SECRET)"
export SMS_RELAY_URL="$(get SMS_RELAY_URL)" SMS_RELAY_TOKEN="$(get SMS_RELAY_TOKEN)"
if [ $save = 1 ]; then backup; exit; fi

# Without an SMS service the sandbox shows sign-in codes on the screen
sms="SMS_RELAY_URL SMS_RELAY_TOKEN"
if [ "$mode" = sandbox ] && [ -z "$(get SMS_RELAY_URL)$(get SMS_RELAY_TOKEN)" ]; then sms=; fi
# Without Cashfree riders pay the pass by hand
cashfree="CASHFREE_ID CASHFREE_SECRET"
if [ -z "$CASHFREE_ID$CASHFREE_SECRET" ]; then cashfree=; fi
echo "Checking prod/.env ($mode)"
for key in MYSQL_PASSWORD MYSQL_ROOT_PASSWORD MONGO_PASSWORD ADMIN_TOKEN DOMAIN TUNNEL_TOKEN $cashfree GOOGLE_SERVER_KEY $sms COMPANY_CIN SUPPORT_EMAIL SUPPORT_PHONE $offsite; do
  value=$(get $key)
  if [ -z "$value" ]; then no "$key is empty"
  elif [[ $value =~ [[:space:]\"\'\$#] ]]; then no "$key contains a quote, space, \$ or #"
  fi
done
for key in MYSQL_PASSWORD MYSQL_ROOT_PASSWORD MONGO_PASSWORD ADMIN_TOKEN; do
  [[ $(get $key) =~ ^[A-Za-z0-9_-]{32,}$ ]] || no "$key needs at least 32 letters, digits, - or _"
done
[[ $(get DOMAIN) =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || no "DOMAIN must look like api.example.com, without https://"
for key in COMPANY_NAME COMPANY_ADDRESS GRIEVANCE_OFFICER; do
  [[ $(get $key) =~ ^[^\"\'\$#]+$ ]] || no "$key is empty or contains a quote, \$ or #"
done
[[ $(get SUPPORT_PHONE) =~ ^\+91[0-9]{10}$ ]] || no "SUPPORT_PHONE must look like +919876543210"
[[ $mode = live && $(get DOMAIN) == *.workers.dev ]] && no "Cashfree takes no real payments on workers.dev. Use your own domain"
[[ $(get SUPPORT_EMAIL) == ?*@?*.?* ]] || no "SUPPORT_EMAIL must be an email address"
[[ $(get SMS_PER_DAY) =~ ^[0-9]*$ ]] || no "SMS_PER_DAY must be a number"
[ -z "$sms" ] || [[ $(get SMS_RELAY_URL) == https://* ]] || no "SMS_RELAY_URL must start with https://"
[ "$(git ls-files .env 2>/dev/null)" = "" ] || no "prod/.env is in git. Remove it and replace every secret in it"

if [ $bad = 0 ]; then
  # These ask each service about nothing real, so they cost nothing. Keys go through stdin to stay out of the process list.
  if [ -n "$cashfree" ]; then
    host=sandbox.cashfree.com
    [ $mode = live ] && host=api.cashfree.com
    code=$(printf 'header = "x-client-id: %s"\nheader = "x-client-secret: %s"\n' "$CASHFREE_ID" "$CASHFREE_SECRET" |
      curl -s -K - -m 15 -o /dev/null -w '%{http_code}' -H 'x-api-version: 2025-01-01' "https://$host/pg/subscriptions/rydkro-check" || true)
    case $code in
      000) no "Cannot reach Cashfree" ;;
      401|403) no "Cashfree refused CASHFREE_ID and CASHFREE_SECRET for $mode" ;;
    esac
  fi
  # -4 because the key allows the server's IPv4 address, and the API's container has no other
  for url in https://routes.googleapis.com/directions/v2:computeRoutes https://places.googleapis.com/v1/places:searchText; do
    reply=$(printf 'header = "X-Goog-Api-Key: %s"\n' "$(get GOOGLE_SERVER_KEY)" |
      curl -4 -s -K - -m 15 -H 'X-Goog-FieldMask: *' -H 'Content-Type: application/json' -d '{}' "$url" || true)
    if [ -z "$reply" ]; then no "Cannot reach Google"
    elif [[ $reply =~ API_KEY_INVALID|PERMISSION_DENIED ]]; then no "Google refused GOOGLE_SERVER_KEY for ${url:8:6}. Check the key and that the API is enabled"
    fi
  done
  (umask 077; mkdir -p ../backups) # Docker would create it as root
  docker network inspect rydkro-ota >/dev/null 2>&1 || docker network create rydkro-ota >/dev/null
  if [ -n "$offsite" ] && ! dc run --rm -T offsite 'echo ok | aws s3 cp - "s3://$BUCKET/start-check.txt" && aws s3 ls "s3://$BUCKET" >/dev/null' </dev/null; then
    no "Cannot write to the S3 bucket in BACKUP_BUCKET. Check its name, BACKUP_KEY_ID and BACKUP_KEY_SECRET"
  fi
  getent hosts "$(get DOMAIN)" >/dev/null || no "$(get DOMAIN) does not point anywhere yet. Set it up in Cloudflare"
fi
[ $bad = 0 ] || { echo "Not started."; exit 1; }
if [ -n "$sms" ]; then echo "  Settings are good. SMS can only be proved by signing in."
else echo "  Settings are good. WARNING: no SMS service, so codes are shown on screen and anybody can sign in as any number. Use only test data."
fi
[ -n "$cashfree" ] || echo "  No Cashfree keys: riders pay the pass by hand to the UPI ID set in the admin under Settings."
if [ $check = 1 ]; then exit; fi

if [ $mode = live ] && [ $live = 0 ]; then echo "CASHFREE_MODE is live, so real money will move. Add --live to confirm."; exit 1; fi
if [ $mode = sandbox ] && [ $live = 1 ]; then echo "CASHFREE_MODE is still sandbox in prod/.env."; exit 1; fi
if [ $mode = sandbox ] && [ -n "$(docker compose -p rydkro-live -f compose.yaml ps -q)" ]; then
  echo "The live service runs on this server. Test sandbox somewhere else."
  exit 1
fi
image=rydkro-$mode-api # The name compose gives the api image it builds
if [ $build = 0 ] && ! docker image inspect "$image:latest" >/dev/null 2>&1; then
  echo "There is no image $image here. Send one first with a release (docs/Operations.md), or leave out --no-build."
  exit 1
fi
if [ -n "$(dc ps -q --status running mysql)" ]; then backup; fi
wait_for() { # url, tries
  for _ in $(seq "$2"); do
    curl -fs -m 3 "$1/api/status" 2>/dev/null | grep -q '"demo":false' && return
    sleep 2
  done
  return 1
}
# Keep the running version to go back to, but only if it answers, so a broken one never replaces a good one
running=$(dc ps -q --status running api)
if [ -n "$running" ] && wait_for http://127.0.0.1:8787 3; then
  docker tag "$(docker inspect -f '{{.Image}}' "$running")" "$image:previous"
fi
# Build first so a failed build leaves the running version alone
if [ $build = 1 ]; then dc build
else echo "Starting the image built at $(docker image inspect -f '{{.Created}}' "$image:latest")"; fi
if [ $mode = live ]; then docker compose -p rydkro-sandbox -f compose.yaml --profile offsite down; fi
# Without its profile, compose would leave a running copier alone after BACKUP_BUCKET is emptied
[ -n "$offsite" ] || dc --profile offsite rm -sf offsite
if ! dc up -d || ! wait_for http://127.0.0.1:8787 60; then
  dc logs --tail 20 api || true
  if ! docker image inspect "$image:previous" >/dev/null 2>&1; then
    echo "The API did not start, and there is no earlier version to go back to, as on a first release."
  elif docker tag "$image:previous" "$image:latest" && dc up -d --no-build api && wait_for http://127.0.0.1:8787 60; then
    echo "The new version did not start, so the previous version is running again. The database was not touched."
  else
    dc logs --tail 20 api || true
    echo "The new version did not start and going back failed too, so the API is not working. The database was not touched."
  fi
  exit 1
fi
wait_for "https://$(get DOMAIN)" 45 || { dc logs --tail 20 tunnel; echo "Running, but https://$(get DOMAIN) does not answer. Check the tunnel in Cloudflare."; exit 1; }
echo "Rydkro ($mode) is running at https://$(get DOMAIN)"

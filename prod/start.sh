#!/usr/bin/env bash
# Runs Rydkro on a server with HTTPS: checks prod/.env, saves the database, builds and starts.
#   --check   only check the settings
#   --backup  only save the database
#   --live    needed as well once CASHFREE_MODE=live, because real money then moves
set -euo pipefail
cd "$(dirname "$0")"
check=0 save=0 live=0
for arg in "$@"; do
  case $arg in
    --check) check=1 ;;
    --backup) save=1 ;;
    --live) live=1 ;;
    *) echo "Unknown option $arg"; exit 2 ;;
  esac
done

if [ ! -f .env ]; then
  (umask 077; while IFS= read -r line; do
    case $line in
      MYSQL_PASSWORD=|MYSQL_ROOT_PASSWORD=|ADMIN_TOKEN=) echo "$line$(openssl rand -hex 24)" ;;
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
  file="../backups/$mode-day-$(date +%d).sql.gz"
  (umask 077; mkdir -p ../backups &&
    dc exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction rydkro' | gzip > "$file.part") ||
    { echo "The backup failed, so nothing was changed."; exit 1; }
  mv "$file.part" "$file"
  echo "Saved the database to ${file#../}. Copy it off this server."
}

bad=0
no() { echo "  FIX  $1"; bad=1; }
[ "$mode" = sandbox ] || [ "$mode" = live ] || { no "CASHFREE_MODE must be sandbox or live"; exit 1; }
if [ $save = 1 ]; then backup; exit; fi

echo "Checking prod/.env ($mode)"
for key in MYSQL_PASSWORD MYSQL_ROOT_PASSWORD ADMIN_TOKEN DOMAIN CASHFREE_ID CASHFREE_SECRET GOOGLE_SERVER_KEY SMS_RELAY_URL SMS_RELAY_TOKEN SUPPORT_EMAIL; do
  value=$(get $key)
  if [ -z "$value" ]; then no "$key is empty"
  elif [[ $value =~ [[:space:]\"\'\$#] ]]; then no "$key contains a quote, space, \$ or #"
  fi
done
for key in MYSQL_PASSWORD MYSQL_ROOT_PASSWORD ADMIN_TOKEN; do
  [[ $(get $key) =~ ^[A-Za-z0-9_-]{32,}$ ]] || no "$key needs at least 32 letters, digits, - or _"
done
[[ $(get DOMAIN) =~ ^([a-z0-9-]+\.)+[a-z]{2,}$ ]] || no "DOMAIN must look like api.example.com, without https://"
[[ $(get COMPANY_NAME) =~ ^[^\"\'\$#]+$ ]] || no "COMPANY_NAME is empty or contains a quote, \$ or #"
[[ $(get SUPPORT_EMAIL) == ?*@?*.?* ]] || no "SUPPORT_EMAIL must be an email address"
[[ $(get SMS_PER_DAY) =~ ^[0-9]*$ ]] || no "SMS_PER_DAY must be a number"
[[ $(get SMS_RELAY_URL) == https://* ]] || no "SMS_RELAY_URL must start with https://"
[ "$(git ls-files .env 2>/dev/null)" = "" ] || no "prod/.env is in git. Remove it and replace every secret in it"

if [ $bad = 0 ]; then
  # These ask each service about nothing real, so they cost nothing. Keys go through stdin to stay out of the process list.
  host=sandbox.cashfree.com
  [ $mode = live ] && host=api.cashfree.com
  code=$(printf 'header = "x-client-id: %s"\nheader = "x-client-secret: %s"\n' "$(get CASHFREE_ID)" "$(get CASHFREE_SECRET)" |
    curl -s -K - -m 15 -o /dev/null -w '%{http_code}' -H 'x-api-version: 2025-01-01' "https://$host/pg/links/rydkro-check" || true)
  case $code in
    000) no "Cannot reach Cashfree" ;;
    401|403) no "Cashfree refused CASHFREE_ID and CASHFREE_SECRET for $mode" ;;
  esac
  for url in https://routes.googleapis.com/directions/v2:computeRoutes https://places.googleapis.com/v1/places:searchText; do
    reply=$(printf 'header = "X-Goog-Api-Key: %s"\n' "$(get GOOGLE_SERVER_KEY)" |
      curl -s -K - -m 15 -H 'X-Goog-FieldMask: *' -H 'Content-Type: application/json' -d '{}' "$url" || true)
    if [ -z "$reply" ]; then no "Cannot reach Google"
    elif [[ $reply =~ API_KEY_INVALID|PERMISSION_DENIED ]]; then no "Google refused GOOGLE_SERVER_KEY for ${url:8:6}. Check the key and that the API is enabled"
    fi
  done
  getent hosts "$(get DOMAIN)" >/dev/null || no "$(get DOMAIN) does not point anywhere yet. Add its DNS record"
fi
[ $bad = 0 ] || { echo "Not started."; exit 1; }
echo "  Settings are good. SMS can only be proved by signing in."
if [ $check = 1 ]; then exit; fi

if [ $mode = live ] && [ $live = 0 ]; then echo "CASHFREE_MODE is live, so real money will move. Add --live to confirm."; exit 1; fi
if [ $mode = sandbox ] && [ $live = 1 ]; then echo "CASHFREE_MODE is still sandbox in prod/.env."; exit 1; fi
if [ $mode = sandbox ] && [ -n "$(docker compose -p rydkro-live -f compose.yaml ps -q)" ]; then
  echo "The live service runs on this server. Test sandbox somewhere else."
  exit 1
fi
if [ -n "$(dc ps -q --status running mysql)" ]; then backup; fi
# Build first so a failed build leaves the running version alone
dc build
if [ $mode = live ]; then docker compose -p rydkro-sandbox -f compose.yaml down; fi
(umask 077; mkdir -p ../backups) # Docker would create it as root
dc up -d

wait_for() { # url, tries
  for _ in $(seq "$2"); do
    curl -fs -m 3 "$1/api/status" 2>/dev/null | grep -q '"demo":false' && return
    sleep 2
  done
  return 1
}
wait_for http://127.0.0.1:8787 60 || { dc logs --tail 20 api; echo "The API did not start."; exit 1; }
wait_for "https://$(get DOMAIN)" 45 || { dc logs --tail 20 https; echo "Running, but https://$(get DOMAIN) does not answer. Open ports 80 and 443 and check DNS."; exit 1; }
echo "Rydkro ($mode) is running at https://$(get DOMAIN)"

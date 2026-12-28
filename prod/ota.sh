#!/usr/bin/env bash
# Runs the server that sends new app code to phones, on the same machine as prod/start.sh but apart from it.
#   up                 starts or updates it and saves its database to backups/ota.sql.gz
#   setup              once, after the first up: makes the app with its signing key, and a key for GitHub
#   everyone RUNTIME   gives the update that some phones have to all of them
#   undo RUNTIME       takes the newest update back, once: running it again changes nothing
# RUNTIME names the installed app version an update fits, as 12 characters 0-9 and a-f.
# GitHub's public logs show what everyone and undo print, so keep that free of details.
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-} $#" in
  "up 1" | "setup 1") ;;
  "everyone 2" | "undo 2") [[ $2 =~ ^[0-9a-f]{12}$ ]] || { echo "RUNTIME must be 12 characters 0-9 and a-f."; exit 2; } ;;
  *) echo "Use: ota.sh up | setup | everyone RUNTIME | undo RUNTIME"; exit 2 ;;
esac
dump=../backups/ota.sql.gz
url=http://127.0.0.1:3000

if [ ! -f .env.ota ]; then
  if [ -f "$dump" ]; then
    echo "backups/ota.sql.gz is there but prod/.env.ota is not. The signing key in that backup opens only with that file, so bring it back first."
    exit 1
  fi
  [ "$1" = up ] || { echo "Run prod/ota.sh up first."; exit 1; }
  # The odd email: ten wrong passwords lock an address for 15 minutes, so strangers must not guess it
  # The password starts with Aa1- because the server wants each kind of character
  (umask 077; cat > .env.ota <<END
OTA_DB_PASSWORD=$(openssl rand -hex 24)
OTA_MASTER_KEY=$(openssl rand -base64 32)
OTA_JWT_SECRET=$(openssl rand -hex 32)
OTA_ADMIN_EMAIL=admin-$(openssl rand -hex 4)@rydkro.invalid
OTA_ADMIN_PASSWORD=Aa1-$(openssl rand -hex 24)
END
  )
  echo "Created prod/.env.ota. Keep a copy off this server: without it no backup of the signing key can be opened,"
  echo "and installed apps then take no updates until people install a new version from the store."
fi
get() { sed -n "s/^$1=//p" .env.ota | tail -1; }
dc() { docker compose --env-file .env.ota -f ota.yaml "$@"; }
sql() { dc exec -T db psql -U xprem -v ON_ERROR_STOP=1 "$@"; }
save() {
  if [ -f "$dump" ] && [ "$(sql -Atc 'SELECT count(*) FROM apps')" = 0 ]; then
    echo "This database has no app, so the older backups/ota.sql.gz was kept."
    return
  fi
  (umask 077; mkdir -p ../backups && dc exec -T db pg_dump -U xprem | gzip > "$dump.part") ||
    { echo "Saving the database failed."; exit 1; }
  mv "$dump.part" "$dump"
  echo "Saved the database to backups/ota.sql.gz."
}

if [ "$1" = up ]; then
  docker network inspect rydkro-ota >/dev/null 2>&1 || docker network create rydkro-ota >/dev/null
  dc up -d --wait db
  if [ -f "$dump" ] && [ "$(sql -Atc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")" = 0 ]; then
    gzip -t "$dump" # Or a file cut short would restore in part
    gunzip < "$dump" | sql -q -1 >/dev/null
    echo "Restored backups/ota.sql.gz. It holds no update files, so publish the newest update again."
  fi
  dc up -d --wait || { dc logs --tail 20 ota; echo "The update server did not start."; exit 1; }
  save
  exit
fi

# Secrets go through stdin to stay out of the process list
send() { # curl arguments
  local reply
  reply=$(curl -sS --fail-with-body -m 60 "$@") || { echo "The update server refused: $reply" >&2; return 1; }
  echo "$reply"
}
api() { # method, path, body
  printf 'header = "Authorization: Bearer %s"\n' "$token" | send -K - -X "$1" ${3:+--json "$3"} "$url/api/apps$2"
}
pick() { python3 -c "import json, sys; v = json.load(sys.stdin); print($1)"; }
reply=$(printf 'email=%s&password=%s' "$(get OTA_ADMIN_EMAIL)" "$(get OTA_ADMIN_PASSWORD)" | send --data @- "$url/auth/login")
token=$(pick 'v["token"]' <<< "$reply")
reply=$(api GET "")
app=$(pick 'v[0]["id"] if v else ""' <<< "$reply")

if [ "$1" = setup ]; then
  if [ -n "$app" ]; then
    echo "The app $app exists already. A new one would sign with another key, which installed apps refuse."
    echo "If the first setup stopped halfway and no phone has the app yet, delete it in the dashboard and run this again."
    exit 1
  fi
  reply=$(api POST "" '{"name":"Rydkro","keysConfig":{"mode":"database"}}')
  app=$(pick 'v["appId"]' <<< "$reply")
  for name in internal production; do
    api POST "/$app/branches" "{\"branchName\":\"$name\"}" >/dev/null
    api POST "/$app/channels" "{\"channelName\":\"$name\",\"branchName\":\"$name\"}" >/dev/null
  done
  certificate=$(api GET "/$app/certificate")
  reply=$(api POST "/$app/apiKeys" '{"name":"github"}')
  (umask 077; echo "$certificate" > ota.pem; pick 'v["apiKey"]' <<< "$reply" > ota-github.key)
  echo "App ID: $app"
  echo "Certificate: prod/ota.pem. It is public and belongs in the app as app/certs/ota.pem."
  echo "API key: prod/ota-github.key. Make it a secret on GitHub, then delete the file."
  save
  exit
fi

[ -n "$app" ] || { echo "There is no app yet. Run prod/ota.sh setup first."; exit 1; }
updates="/$app/branch/production/runtimeVersion/$2"
if [ "$1" = everyone ]; then
  api PUT "$updates/rollout" '{"percentage":100}' >/dev/null
  echo "All phones with $2 now get the newest update."
  exit
fi

reply=$(api GET "$updates/rollout")
if [ "$(pick 'v["active"]' <<< "$reply")" = True ]; then
  api POST "$updates/rollout/revert" '{}' >/dev/null
  echo "Took back the update that some phones with $2 had."
  exit
fi
reply=$(api GET "$updates/updates?limit=100")
# Newest first. Android and iPhone updates share the list, and each goes back to its own earlier one
plan=$(python3 -c '
import json, sys
last = {}
for update in json.load(sys.stdin)["items"]:
    last.setdefault(update["platform"], []).append(update)
for platform, (newest, *older) in last.items():
    # Only a new publish has both a group and a message. Without them the newest is what an undo or the dashboard
    # put back, and the one before it is the bad update, which must not go out again
    if not (newest.get("publishGroup") and newest.get("message")): step = "done"
    # Going back to the built-in code is listed as an update too, but cannot be published again
    elif not older or older[0]["updateUUID"] == "Rollback to embedded": step = "embedded"
    else: step = older[0]["updateId"]
    print(platform, step)
' <<< "$reply")
[ -n "$plan" ] || { echo "There is no update for $2."; exit 1; }
while read -r platform step; do
  if [ "$step" = done ]; then
    echo "The newest update for $2 ($platform) was already taken back."
  elif [ "$step" = embedded ]; then
    api POST "$updates/rollback" "{\"platform\":\"$platform\",\"message\":\"Undone with prod/ota.sh\"}" >/dev/null
    echo "Phones with $2 ($platform) go back to the code built into the app."
  else
    api POST "$updates/republish" "{\"updateId\":\"$step\"}" >/dev/null
    echo "Phones with $2 ($platform) go back to the update before."
  fi
done <<< "$plan"

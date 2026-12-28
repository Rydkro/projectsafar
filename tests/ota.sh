#!/usr/bin/env bash
# prod/ota.sh keeps the signing key safe, undoes an update in every case and prints no secret.
# Uses stand-ins for Docker and the update server.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
export STATE="$tmp/state"
# The files tables and apps hold what the database counts
cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "docker $*" >> "$STATE/calls"
case "$*" in
  "network inspect "*) [ -f "$STATE/network" ] ;;
  "network create "*) touch "$STATE/network" ;;
  *"FROM pg_tables"*) cat "$STATE/tables" ;;
  *"FROM apps") cat "$STATE/apps" ;;
  *" pg_dump "*) echo "new dump"; [ "$FAIL" != dump ] ;;
  *" psql "*) cat > "$STATE/restored" ;;
  *" up -d --wait") [ "$FAIL" != up ] ;;
esac
STUB
# Answers like the update server, and notes what came through stdin
cat > "$tmp/bin/curl" <<'STUB'
#!/usr/bin/env bash
echo "curl $*" >> "$STATE/calls"
cat >> "$STATE/stdin"; echo >> "$STATE/stdin"
case "$*" in
  */auth/login) [ "$FAIL" != login ] || { echo '{"detail":"Invalid credentials"}'; exit 22; }
    echo '{"token":"secret-token","refreshToken":"secret-refresh"}' ;;
  *"GET http://127.0.0.1:3000/api/apps") cat "$STATE/list" ;;
  *"/api/apps") echo '{"appId":"app-1"}' ;;
  *"/certificate") echo "-----BEGIN CERTIFICATE-----" ;;
  *"/apiKeys") echo '{"apiKey":"secret-key"}' ;;
  *"GET "*"/rollout") echo "{\"active\":$ROLLOUT,\"updates\":[]}" ;;
  *"/updates?limit=100") echo "{\"items\":$UPDATES,\"nextCursor\":null}" ;;
esac
STUB
chmod +x "$tmp/bin/"*

fresh() { # a server without anything
  rm -rf "$STATE" "$tmp/prod" "$tmp/backups"
  mkdir "$STATE" "$tmp/prod"
  cp prod/ota.sh "$tmp/prod/" # Never the real prod/.env.ota
  echo 0 | tee "$STATE/tables" > "$STATE/apps"
  echo '[]' > "$STATE/list"
  export FAIL='' ROLLOUT=false UPDATES='[]'
}
run() {
  : > "$STATE/calls"
  : > "$STATE/stdin"
  code=0
  PATH="$tmp/bin:$PATH" bash "$tmp/prod/ota.sh" "$@" > "$STATE/out" 2>&1 || code=$?
  local secret
  for secret in secret- $(sed -n 's/^OTA_[A-Z_]*=//p' "$tmp/prod/.env.ota" 2>/dev/null); do
    ! grep -qF -- "$secret" "$STATE/out" "$STATE/calls" || fail "a secret was shown: $secret"
  done
}
fail() { echo "FAILED: $1"; cat "$STATE/out" "$STATE/calls"; exit 1; }
exits() { [ $code = "$1" ] || fail "exit $code, not $1"; }
says() { grep -qF -- "$1" "$STATE/out" || fail "no message: $1"; }
called() { grep -qF -- "$1" "$STATE/calls" || fail "no call: $1"; }
never() { ! grep -qF -- "$1" "$STATE/calls" || fail "unwanted call: $1"; }
private() { [ "$(stat -c %a "$tmp/$1")" = 600 ] || fail "$1 can be read by others"; }
dumped() { [ "$(gunzip < "$tmp/backups/ota.sql.gz")" = "$1" ] || fail "the backup is not the $1"; }
old_dump() { mkdir -p "$tmp/backups"; echo "old dump" | gzip > "$tmp/backups/ota.sql.gz"; }
id=0123456789ab

fresh
for args in "" "up now" "everyone" "undo" "undo 0123456789AB" "undo 0123456789ab0" "everyone ../../x" "down"; do
  run $args # Unquoted on purpose: these are separate arguments
  exits 2; never "docker"; never "curl"
done
for args in setup "undo $id"; do
  run $args
  exits 1; says "Run prod/ota.sh up first"
done

# The first start
run up
exits 0; called "network create rydkro-ota"; called "up -d --wait db"; private prod/.env.ota
private backups/ota.sql.gz; dumped "new dump"; [ ! -e "$STATE/restored" ] || fail "nothing to restore"
[ "$(grep -cE '^OTA_[A-Z_]+=.{20,}$' "$tmp/prod/.env.ota")" = 5 ] || fail "a secret is missing"
grep -qE '^OTA_MASTER_KEY=[A-Za-z0-9+/]{43}=$' "$tmp/prod/.env.ota" || fail "the master key must be 32 bytes"
cp "$tmp/prod/.env.ota" "$tmp/env"

# A database without an app must not replace a backup that may hold the signing key
old_dump; echo 40 > "$STATE/tables"
run up
exits 0; says "was kept"; dumped "old dump"; never "network create"; [ ! -e "$STATE/restored" ] || fail "restored over a database"
cmp -s "$tmp/env" "$tmp/prod/.env.ota" || fail "the secrets changed"

echo 1 > "$STATE/apps"; FAIL=dump
run up
exits 1; says "Saving the database failed"; dumped "old dump"
FAIL=up
run up
exits 1; says "The update server did not start"; dumped "old dump"

# A new server with the backup and its secrets
fresh; old_dump; cp "$tmp/env" "$tmp/prod/.env.ota"; echo 1 > "$STATE/apps"
run up
exits 0; [ "$(cat "$STATE/restored")" = "old dump" ] || fail "not restored"; dumped "new dump"
echo "cut short" > "$tmp/backups/ota.sql.gz"; rm "$STATE/restored"
run up
[ $code != 0 ] && [ ! -e "$STATE/restored" ] || fail "a broken backup must not be restored"
rm "$tmp/prod/.env.ota"
run up
exits 1; says "prod/.env.ota is not"; never docker; [ ! -e "$tmp/prod/.env.ota" ] || fail "made new secrets"

fresh; cp "$tmp/env" "$tmp/prod/.env.ota"; mkdir "$tmp/backups"
FAIL=login
run setup
exits 1; says "Invalid credentials"; never "/api/apps"
FAIL=''
run "undo" $id
exits 1; says "Run prod/ota.sh setup first"
echo 1 > "$STATE/apps"
run setup
exits 0; says "App ID: app-1"; says prod/ota.pem; says prod/ota-github.key; dumped "new dump"
grep -qF "password=$(sed -n 's/^OTA_ADMIN_PASSWORD=//p' "$tmp/env")" "$STATE/stdin" || fail "no password sent"
grep -qF "Authorization: Bearer secret-token" "$STATE/stdin" || fail "no token sent"
called '{"channelName":"internal","branchName":"internal"}'; called '{"channelName":"production","branchName":"production"}'
[ "$(cat "$tmp/prod/ota-github.key")" = secret-key ] || fail "no API key"; private prod/ota-github.key
grep -q "BEGIN CERTIFICATE" "$tmp/prod/ota.pem" || fail "no certificate"
echo '[{"id":"app-1"}]' > "$STATE/list"
run setup
exits 1; says "The app app-1 exists already"; never "-X POST"

path=/api/apps/app-1/branch/production/runtimeVersion/$id
run everyone $id
exits 0; called "-X PUT --json {\"percentage\":100} http://127.0.0.1:3000$path/rollout"; never docker

# undo takes a rollout back, else publishes the update before again, else goes back to the built-in code
ROLLOUT=true
run undo $id
exits 0; called "$path/rollout/revert"; never /republish; never "$path/rollback"
ROLLOUT=false
run undo $id
exits 1; says "There is no update for $id"; never "-X POST"
# As xprem lists them: only a publish has a group, and what an undo puts back has no message either
item() { echo "{\"updateId\":\"$1\",\"platform\":\"$2\",\"updateUUID\":\"uuid-$1\",\"message\":\"Commit\",\"publishGroup\":\"group-$1\"}"; }
copy() { echo "{\"updateId\":\"$1\",\"platform\":\"$2\",\"updateUUID\":\"uuid-$1\",\"commitHash\":\"${3:-}\"}"; }
embedded() { echo "{\"updateId\":\"$1\",\"platform\":\"$2\",\"updateUUID\":\"Rollback to embedded\"${3:+,\"message\":\"$3\"}}"; }
UPDATES="[$(item 9 android),$(item 8 ios),$(item 7 android),$(item 6 android)]"
run undo $id
exits 0; called "-X POST --json {\"updateId\":\"7\"} http://127.0.0.1:3000$path/republish"
called "{\"platform\":\"ios\",\"message\":\"Undone with prod/ota.sh\"} http://127.0.0.1:3000$path/rollback"
[ "$(grep -c -- '-X POST' "$STATE/calls")" = 2 ] || fail "one call for each platform"

# A second undo must not send out the bad update, 8, that the first one took back: after a reverted rollout,
# a republished update, the built-in code by a revert and by undo, and a group republished in the dashboard
for newest in "$(copy 9 android)" "$(copy 9 android abc)" "$(embedded 9 android)" "$(embedded 9 android "Undone with prod/ota.sh")" \
  '{"updateId":"9","platform":"android","updateUUID":"uuid-9","publishGroup":"group-9"}'; do
  UPDATES="[$newest,$(item 8 android),$(item 7 android)]"
  run undo $id
  exits 0; says "The newest update for $id (android) was already taken back"; never "-X POST"
done
# Only the iPhone update is left to take back, as after a first run that broke off halfway
UPDATES="[$(copy 9 android),$(item 8 ios),$(item 7 android),$(item 6 ios),$(item 5 android)]"
run undo $id
exits 0; says "$id (android) was already taken back"; called '{"updateId":"6"}'
[ "$(grep -c -- '-X POST' "$STATE/calls")" = 1 ] || fail "Android must stay as it is"
# A new publish, 10, after an undo goes back to what that undo put back, not to the bad 8
UPDATES="[$(item 10 android),$(copy 9 android),$(item 8 android),$(item 7 android)]"
run undo $id
exits 0; called '{"updateId":"9"}'; never '{"updateId":"8"}'; never "$path/rollback"
UPDATES="[$(item 10 android),$(embedded 9 android),$(item 8 android)]"
run undo $id
exits 0; called "$path/rollback"; never /republish

echo "Updates passed"

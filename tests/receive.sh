#!/usr/bin/env bash
# What GitHub's SSH key can and cannot do on the server. Uses a real git repository and stand-ins for Docker, start.sh and ota.sh.
set -euo pipefail
script=${1:-$(dirname "$0")/../prod/receive.sh}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
export STATE="$tmp/state" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
mkdir -p "$STATE" "$tmp/bin" "$tmp/work/prod" "$tmp/work/api"
# The files now and latest hold the image that runs and the one with the server's name, loaded the one just sent,
# up the mode of the service that runs
cat > "$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
if [ "$1" = ps ]; then [[ $* != *"rydkro-$(cat "$STATE/up")-api-1"* ]] || echo id; exit; fi
echo "$*" >> "$STATE/calls"
case "$*" in
  load) name=$(cat); echo "$name" > "$STATE/loaded"; echo "Loaded image: ${name%=*}:latest" ;;
  "tag rydkro-test-api:latest "*) cp "$STATE/loaded" "$STATE/latest" ;;
  "tag "*) echo "$2" > "$STATE/latest" ;;
  "inspect "*) cat "$STATE/now" ;;
  "image inspect "*) cat "$STATE/loaded" ;;
esac
STUB
chmod +x "$tmp/bin/docker"
export PATH="$tmp/bin:$PATH"

cp "$script" "$tmp/work/prod/receive.sh"
cat > "$tmp/work/prod/start.sh" <<'STUB'
echo "begin $*" >> "$STATE/calls"
while [ -e "$STATE/hold" ]; do sleep 0.1; done
echo "end" >> "$STATE/calls"
echo "api-1  | SECRET"
case "$(cat "$STATE/fail")" in
  start) echo "The new version did not start, so the previous version is running again."; exit 7 ;;
  log) exit 8 ;;
esac
cp "$STATE/latest" "$STATE/now"
case "$*" in *--live) echo live ;; *) echo sandbox ;; esac > "$STATE/up"
if [ "$(cat "$STATE/fail")" = public ]; then echo "Running, but https://api.example.com does not answer."; exit 9; fi
echo "Rydkro (sandbox) is running at https://api.example.com"
STUB
cat > "$tmp/work/prod/ota.sh" <<'STUB'
echo "ota $*" >> "$STATE/calls"
echo "OTA OUTPUT"
[ "$(cat "$STATE/fail")" != ota ]
STUB
work() { git -C "$tmp/work" -c user.name=t -c user.email=t@example.com "$@"; }
server() { git -C "$tmp/server" "$@"; }
commit() { # file, name of the variable for the commit
  echo "$2" >> "$tmp/work/$1"
  work add -A; work commit -qm "$2"
  printf -v "$2" %s "$(work rev-parse HEAD)"
}
work init -qb main
commit api/code first; commit api/code second; commit README.md words; commit api/code third; commit api/code fourth
work checkout -qb side; commit api/code side; work checkout -q main
git clone -q --bare "$tmp/work" "$tmp/origin"
git clone -q "$tmp/origin" "$tmp/server"
printf '%s\n' /prod/.env /prod/.lock '/prod/.deployed*' /prod/deploy.log > "$tmp/server/.git/info/exclude"
echo CASHFREE_MODE=sandbox > "$tmp/server/prod/.env"
server checkout -q --detach "$first"
echo old | tee "$STATE/now" > "$STATE/latest"

send() { # command, what fails, image
  echo "${2:-}" > "$STATE/fail"; : > "$STATE/calls"
  code=0
  printf %s "${3:-rydkro-test-api=new}" | gzip |
    SSH_ORIGINAL_COMMAND=$1 bash "$tmp/server/prod/receive.sh" > "$STATE/out" 2>&1 || code=$?
}
fail() { echo "FAILED: $1"; cat "$STATE/out" "$STATE/calls"; exit 1; }
exits() { [ $code = "$1" ] || fail "exit $code, not $1"; }
says() { grep -qF -- "$1" "$STATE/out" || fail "no message: $1"; }
called() { grep -qxF -- "$1" "$STATE/calls" || fail "no call: $1"; }
untouched() { [ ! -s "$STATE/calls" ] || fail "nothing may be called"; }
at() { [ "$(server rev-parse HEAD)" = "$1" ] || fail "the files are not at $1"; }
holds() { [ "$(cat "$STATE/$1")" = "$2" ] || fail "$1 is not $2"; }
deployed() { [ "$(cat "$tmp/server/prod/.deployed")" = "$1 ${2:-sandbox}" ] || fail ".deployed is not $1 ${2:-sandbox}"; }
until_ok() { for _ in $(seq 100); do "$@" 2>/dev/null && return; sleep 0.1; done; fail "timeout: $*"; }

# Only the exact commands
for bad in "" deploy "deploy $first" "deploy $first test" "deploy ${first:1} sandbox" "deploy ${first^^} sandbox" "deploy main sandbox" \
  "deploy $first sandbox live" "deploy $first sandbox; touch $tmp/evil" "deploy \$(touch $tmp/evil) sandbox" "deploy $first sandbox"$'\n' \
  "deploy $first sandbox"$'\n'"touch $tmp/evil" "x"$'\n'"deploy $first sandbox" " deploy $first sandbox" "deploy  $first sandbox" \
  "ota up" "ota everyone" "ota everyone 0123456789ab x" "ota undo 0123456789abc" "ota undo \`touch $tmp/evil\`" "ota undo 0123456789ab"$'\n' \
  "ota undo;touch 0123456789ab" "bash" "touch $tmp/evil"; do
  send "$bad"
  exits 2; says "This key can only deploy"; untouched
done
[ ! -e "$tmp/evil" ] || fail "a command was run"
for verb in everyone undo; do
  send "ota $verb 0123456789ab"
  exits 0; called "ota $verb 0123456789ab"; says "OTA OUTPUT"
done
send "ota undo 0123456789ab" ota
exits 1

send "deploy $second live"
exits 1; says "does not run live"; untouched; at "$first"
send "deploy $side sandbox"
exits 1; says "is not on main"; untouched; at "$first"
send "deploy 0123456789012345678901234567890123456789 sandbox"
exits 1; says "is not on main"; untouched

echo mine >> "$tmp/server/api/code"
send "deploy $second sandbox"
exits 1; says "Files were changed on the server"; untouched; at "$first"
grep -q mine "$tmp/server/api/code" || fail "the change on the server is lost"
server checkout -q api/code

send "deploy $second sandbox" "" other=new
exits 1; says "did not arrive whole"; holds latest old; at "$first"
code=0
printf 'rydkro-test-api=new' | gzip | head -c 30 |
  SSH_ORIGINAL_COMMAND="deploy $second sandbox" bash "$tmp/server/prod/receive.sh" > "$STATE/out" 2>&1 || code=$?
exits 1; says "did not arrive whole"; holds latest old; at "$first"

send "deploy $second sandbox"
exits 0; called "begin --no-build"; called "ota up"; called "image prune -f"; holds now rydkro-test-api=new; at "$second"; deployed "$second"
[ "$(cat "$STATE/out")" = "Rydkro (sandbox) is running at https://api.example.com" ] || fail "only the last line may be printed"
grep -q SECRET "$tmp/server/prod/deploy.log" || fail "the log is not kept"
[ "$(stat -c %a "$tmp/server/prod/deploy.log")" = 600 ] || fail "others can read the log"

send "deploy $first sandbox"
exits 1; says "is older than"; untouched; at "$second"; deployed "$second"

# The same code again, and an image larger than a pipe holds, which must still be read
for same in "$second" "$words"; do
  code=0; : > "$STATE/calls"
  head -c 300000 /dev/urandom | SSH_ORIGINAL_COMMAND="deploy $same sandbox" bash "$tmp/server/prod/receive.sh" > "$STATE/out" 2>&1 || code=$?
  exits 0; says "nothing was restarted"; untouched; deployed "$second"
done

# A failed start: the files go back with the image, and the log stays on the server
send "deploy $third sandbox" start rydkro-test-api=bad
exits 7; says "the previous version is running again"; at "$second"; deployed "$second"; holds latest rydkro-test-api=new
send "deploy $third sandbox" log rydkro-test-api=bad
exits 8; says "ended with code 8"; at "$second"; deployed "$second"; holds latest rydkro-test-api=new
! grep -q SECRET "$STATE/out" || fail "the API's log is public"
! grep -q "ota" "$STATE/calls" || fail "a failed deploy may not reach phones"
# The new version runs, only its address does not answer. Then the last good commit must be deployed again, not skipped
send "deploy $third sandbox" public rydkro-test-api=third
exits 9; says "Running, but"; at "$third"; deployed "$second"; holds latest rydkro-test-api=third
send "deploy $second sandbox"
exits 0; called "begin --no-build"; at "$second"; holds now rydkro-test-api=new

send "deploy $third sandbox" ota
exits 0; says "WARNING"; says "is running at"; at "$third"; deployed "$third"

# The connection drops during the start, and a second deploy waits for the first
: > "$STATE/calls"; : > "$STATE/fail"; touch "$STATE/hold"
echo "$second sandbox" > "$tmp/server/prod/.deployed"
printf 'rydkro-test-api=new' | gzip > "$tmp/image"
SSH_ORIGINAL_COMMAND="deploy $third sandbox" setsid bash "$tmp/server/prod/receive.sh" < "$tmp/image" > >(head -c 0) 2>&1 & first_run=$!
until_ok grep -q begin "$STATE/calls"
kill -HUP -- -$first_run
code=0; wait $first_run 2>/dev/null || code=$?
exits 129
SSH_ORIGINAL_COMMAND="deploy $fourth sandbox" bash "$tmp/server/prod/receive.sh" < "$tmp/image" > "$STATE/out" 2>&1 & second_run=$!
sleep 1
[ "$(grep -c begin "$STATE/calls")" = 1 ] || fail "two deploys ran at once"
at "$third"
rm "$STATE/hold"
code=0; wait $second_run || code=$?
exits 0; at "$fourth"; deployed "$fourth"
[ "$(grep -E '^(begin|end|ota)' "$STATE/calls" | cut -d' ' -f1 | xargs)" = "begin end ota begin end ota" ] || fail "the dropped deploy did not finish"

# A change of mode deploys the same commit too, but never an older one
echo CASHFREE_MODE=live > "$tmp/server/prod/.env"
send "deploy $third live"
exits 1; says "is older than"; untouched
echo live > "$STATE/up" # A live start that failed can leave its container restarting
send "deploy $fourth live"
exits 0; called "begin --no-build --live"; called "tag rydkro-test-api:latest rydkro-live-api:latest"; deployed "$fourth" live
send "deploy $fourth live"
exits 0; says "nothing was restarted"; untouched
# A first start of live that failed may have stopped sandbox, which then must start again
echo CASHFREE_MODE=sandbox > "$tmp/server/prod/.env"
echo "$fourth sandbox" > "$tmp/server/prod/.deployed"
send "deploy $fourth sandbox"
exits 0; called "begin --no-build"; deployed "$fourth"

echo "Receive passed"

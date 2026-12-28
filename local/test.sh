#!/usr/bin/env bash
# Tests everything that needs no real account, on its own ports with a throwaway MySQL and MongoDB.
# Safe to run while `npm run dev` is up; it never touches .mysql.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
step() { printf '\n== %s\n' "$1"; }
# Lists ports instead of connecting: WSL can hang for minutes on a closed one
if ss -ltnH | grep -E ':(3308|8790|8791|27028) '; then echo "These ports are in use. Free them first."; exit 1; fi
tmp=$(mktemp -d)
pids=()
trap 'kill "${pids[@]}" 2>/dev/null; wait 2>/dev/null || true; rm -rf "$tmp"' EXIT
trap 'exit 130' INT TERM HUP
until_ok() { # what, log, command...
  local what=$1 log=$2; shift 2
  for _ in $(seq 60); do "$@" >/dev/null 2>&1 && return; sleep 0.5; done
  echo "$what did not start:"; tail -5 "$log"; exit 1
}

step "Rules, API and TypeScript"
[ app/node_modules/.package-lock.json -nt app/package-lock.json ] || (cd app && npm ci --no-audit --no-fund)
npm test
node tests/worker.mjs
bash tests/release.sh
bash tests/rollback.sh
bash tests/receive.sh
bash tests/ota.sh
(cd app && npm run build -- --logLevel error)
cargo build --manifest-path api/Cargo.toml --locked

step "MySQL save and reload"
mysqld --no-defaults --initialize-insecure --datadir="$tmp/db" --log-error="$tmp/mysql.log"
mysqld --no-defaults --datadir="$tmp/db" --socket="$tmp/s" --pid-file="$tmp/pid" --bind-address=127.0.0.1 \
  --port=3308 --mysqlx=OFF --log-error="$tmp/mysql.log" & pids+=($!)
until_ok MySQL "$tmp/mysql.log" mysqladmin --no-defaults -uroot -S "$tmp/s" ping
mysql --no-defaults -uroot -S "$tmp/s" -e "CREATE DATABASE rydkro_test; CREATE DATABASE rydkro_demo; CREATE DATABASE rydkro;
  CREATE USER t@'%' IDENTIFIED BY 't'; GRANT ALL ON *.* TO t@'%'"
db=mysql://t:t@127.0.0.1:3308
TEST_MYSQL_URL=$db/rydkro_test cargo test --manifest-path api/Cargo.toml --locked -- --ignored mysql_roundtrip

step "MongoDB for locations and figures"
if [ -n "${TEST_MONGO_URL:-}" ]; then echo "Using TEST_MONGO_URL"
elif command -v mongod >/dev/null; then
  mkdir "$tmp/mongo"
  mongod --dbpath "$tmp/mongo" --bind_ip 127.0.0.1 --port 27028 --unixSocketPrefix "$tmp" >"$tmp/mongo.log" & pids+=($!)
  export TEST_MONGO_URL=mongodb://127.0.0.1:27028/rydkro_test
else echo "SKIPPED: mongod is not installed."
fi
if [ -n "${TEST_MONGO_URL:-}" ]; then
  cargo test --manifest-path api/Cargo.toml --locked -- --ignored mongo_roundtrip
fi

export RYDKRO_TEST_HOST=http://127.0.0.1:8790 BIND=127.0.0.1:8790
up() { curl -fs -m 2 "$RYDKRO_TEST_HOST/api/status"; }

step "Demo mode"
(cd api && DEMO=1 DEMO_DATABASE_URL=$db/rydkro_demo exec ./target/debug/rydkro) >"$tmp/demo.log" 2>&1 & demo=$!; pids+=($demo)
until_ok "Demo server" "$tmp/demo.log" up
python3 tests/http_flow.py
kill $demo; wait $demo 2>/dev/null || true

step "Provider mode with fake Cashfree, Google, SMS and push"
export TEST_PROVIDERS=http://127.0.0.1:8791 FAKE_PORT=8791 ADMIN_TOKEN=local-test-only-local-test-only-00 CASHFREE_SECRET=local-test
export COMPANY_NAME="Test Rides Pvt Ltd" COMPANY_ADDRESS="1 Test Road, Hisar" COMPANY_CIN=U1 GRIEVANCE_OFFICER="A Person"
export SUPPORT_EMAIL=help@example.com SUPPORT_PHONE=+911234567890
python3 tests/fake_providers.py 2>"$tmp/fake.log" & pids+=($!)
until_ok "Fake providers" "$tmp/fake.log" curl -fs -m 2 "$TEST_PROVIDERS/state"
start_api() {
  (cd api && unset DEMO CASHFREE_MODE TRUST_PROXY && DATABASE_URL=$db/rydkro CASHFREE_ID=x SITE_URL=https://app.example GOOGLE_SERVER_KEY=x \
    SMS_RELAY_URL=https://sms.example/sms SMS_RELAY_TOKEN=x MONGO_URL="${TEST_MONGO_URL:-}" exec ./target/debug/rydkro) >>"$tmp/api.log" 2>&1 & api=$!; pids+=($api)
  until_ok "API" "$tmp/api.log" up
}
start_api
python3 tests/provider_flow.py "$tmp/tokens" || { tail -5 "$tmp/api.log"; exit 1; }
kill $api; wait $api 2>/dev/null || true
start_api
read -r user admin <"$tmp/tokens"
snapshot() { curl -s -m 5 -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $1" --json '{"op":"snapshot"}' "$RYDKRO_TEST_HOST/api/action"; }
[ "$(snapshot "$user") $(snapshot "$admin")" = "200 401" ] || { echo "A restart must keep phones signed in and sign the admin out."; exit 1; }
echo "Sign-in after a server restart passed"
backup() { [ "$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$RYDKRO_TEST_HOST/api/status/backup")" = "$1" ]; }
backup 503 || { echo "Without a backup /api/status/backup must fail."; exit 1; }
mysql --no-defaults -uroot -S "$tmp/s" rydkro -e "REPLACE INTO settings(id,body) VALUES(2,CAST($(date +%s) AS JSON))"
until_ok "The backup alert" "$tmp/api.log" backup 200
began=$SECONDS code=0
python3 tests/shutdown.py $api "$user" || { tail -5 "$tmp/api.log"; exit 1; }
wait $api || code=$?
[ $code = 0 ] && [ $((SECONDS - began)) -lt 15 ] || { echo "The API must stop by itself: code $code after $((SECONDS - began)) s"; tail -5 "$tmp/api.log"; exit 1; }
start_api
backup 200 || { echo "A restart must not forget the last backup."; exit 1; }
grep -qE '^[0-9a-f]{16} POST /api/session op=- 200 2[0-9]{3}ms$' "$tmp/api.log" || { echo "The slow SMS is missing in the log."; exit 1; }
echo "Clean shutdown, backup alert and log passed"

step "Browser"
if python3 -c 'import playwright' 2>/dev/null; then
  python3 tests/preview.py >"$tmp/preview.log" 2>&1 || { tail -15 "$tmp/preview.log"; exit 1; }
  python3 tests/ringer.py
  printf '\nAll local tests passed.\n'
else
  echo "SKIPPED: needs Python Playwright (pip install playwright && playwright install chromium)."
  printf '\nLocal tests passed, browser tests skipped.\n'
fi

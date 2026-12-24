#!/usr/bin/env bash
# Tests everything that needs no real account, on its own ports and a throwaway MySQL.
# Safe to run while `npm run dev` is up; it never touches .mysql.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
step() { printf '\n== %s\n' "$1"; }
# Lists ports instead of connecting: WSL can hang for minutes on a closed one
if ss -ltnH | grep -E ':(3308|8790|8791) '; then echo "These ports are in use. Free them first."; exit 1; fi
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

export RYDKRO_TEST_HOST=http://127.0.0.1:8790 BIND=127.0.0.1:8790
up() { curl -fs -m 2 "$RYDKRO_TEST_HOST/api/status"; }

step "Demo mode"
(cd api && DEMO=1 DEMO_DATABASE_URL=$db/rydkro_demo exec ./target/debug/rydkro) >"$tmp/demo.log" 2>&1 & demo=$!; pids+=($demo)
until_ok "Demo server" "$tmp/demo.log" up
python3 tests/http_flow.py
kill $demo; wait $demo 2>/dev/null || true

step "Provider mode with fake Cashfree, Google, SMS and push"
export TEST_PROVIDERS=http://127.0.0.1:8791 FAKE_PORT=8791 ADMIN_TOKEN=local-test-only-local-test-only-00 CASHFREE_SECRET=local-test
export COMPANY_NAME="Test Rides Pvt Ltd" SUPPORT_EMAIL=help@example.com
python3 tests/fake_providers.py 2>"$tmp/fake.log" & pids+=($!)
until_ok "Fake providers" "$tmp/fake.log" curl -fs -m 2 "$TEST_PROVIDERS/state"
start_api() {
  (cd api && unset DEMO CASHFREE_MODE CASHFREE_NOTIFY_URL TRUST_PROXY && DATABASE_URL=$db/rydkro CASHFREE_ID=x GOOGLE_SERVER_KEY=x \
    SMS_RELAY_URL=https://sms.example/sms SMS_RELAY_TOKEN=x exec ./target/debug/rydkro) >>"$tmp/api.log" 2>&1 & api=$!; pids+=($api)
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

step "Browser"
if python3 -c 'import playwright' 2>/dev/null; then
  python3 tests/preview.py >"$tmp/preview.log" 2>&1 || { tail -15 "$tmp/preview.log"; exit 1; }
  python3 tests/ringer.py
  printf '\nAll local tests passed.\n'
else
  echo "SKIPPED: needs Python Playwright (pip install playwright && playwright install chromium)."
  printf '\nLocal tests passed, browser tests skipped.\n'
fi

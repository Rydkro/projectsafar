#!/usr/bin/env bash
# Runs the Rydkro demo in WSL/Linux with its own MySQL on 127.0.0.1:3307 and, if installed, MongoDB on 27018. Ctrl+C stops them.
# --fresh deletes the local rides first and starts again from the sample data.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
data="$PWD/.mysql"
sock="$data/s.sock"

if [ ! -f .env.local ]; then
  (umask 077; echo "DEMO_PASSWORD=$(openssl rand -hex 24)" > .env.local)
fi
. ./.env.local
admin() { MYSQL_PWD="$DEMO_PASSWORD" "$@"; }

if curl -fsS -m 2 http://127.0.0.1:8787/api/status >/dev/null 2>&1; then
  echo "Rydkro is already running at http://127.0.0.1:8787. Stop it first."
  exit 1
fi
# A database left behind by a killed terminal would block this one
admin mysqladmin --no-defaults -uroot -S "$sock" shutdown >/dev/null 2>&1 || true
if [ "${1:-}" = --fresh ]; then rm -rf "$data"; fi

[ app/node_modules/.package-lock.json -nt app/package-lock.json ] || (cd app && npm ci --no-audit --no-fund)
(cd app && npm run build)
cargo build --manifest-path api/Cargo.toml --locked

if [ ! -f "$data/.ready" ]; then
  # .ready is written last, so a directory without it holds no rides, only a failed first run
  rm -rf "$data"
  mkdir -m 700 "$data"
  mysqld --no-defaults --initialize-insecure --datadir="$data/db" --log-error="$data/mysqld.log"
  printf '%s\n' "ALTER USER root@localhost IDENTIFIED BY '$DEMO_PASSWORD';" \
    "CREATE DATABASE rydkro_demo;" \
    "CREATE USER rydkro@localhost IDENTIFIED BY '$DEMO_PASSWORD';" \
    "GRANT ALL ON rydkro_demo.* TO rydkro@localhost;" > "$data/init.sql"
fi
init=()
[ -f "$data/init.sql" ] && init=(--init-file="$data/init.sql")
mysqld --no-defaults --datadir="$data/db" --socket="$sock" --pid-file="$data/pid" \
  --bind-address=127.0.0.1 --port=3307 --mysqlx=OFF --log-error="$data/mysqld.log" "${init[@]}" &
db=$!
temp=""
trap 'kill $db $temp 2>/dev/null; wait $db $temp 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM HUP

for _ in $(seq 60); do
  admin mysql --no-defaults -urydkro -S "$sock" -e 'SELECT 1' rydkro_demo >/dev/null 2>&1 && break
  kill -0 $db 2>/dev/null || { tail -5 "$data/mysqld.log"; exit 1; }
  sleep 1
done
admin mysql --no-defaults -urydkro -S "$sock" -e 'SELECT 1' rydkro_demo >/dev/null
rm -f "$data/init.sql"
touch "$data/.ready"

# Its own MongoDB, so data of other projects on this PC stays apart
if command -v mongod >/dev/null; then
  mkdir -p "$data/temp"
  mongod --dbpath "$data/temp" --bind_ip 127.0.0.1 --port 27018 --unixSocketPrefix "$data" --logpath "$data/mongod.log" >/dev/null &
  temp=$!
  export MONGO_URL="mongodb://127.0.0.1:27018/rydkro_temp"
else
  echo "MongoDB is not installed, so there are no analytics. Everything else works."
fi

echo "Open http://127.0.0.1:8787"
cd api
DEMO=1 DEMO_DATABASE_URL="mysql://rydkro:$DEMO_PASSWORD@127.0.0.1:3307/rydkro_demo" ./target/debug/rydkro

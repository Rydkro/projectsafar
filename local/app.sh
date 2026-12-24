#!/usr/bin/env bash
# Opens the phone app on a connected Android device, or boots the Windows "Rydkro" emulator from WSL.
set -euo pipefail
cd "$(dirname "$0")/../app"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
port=8082 # 8081 is Expo's default, so another project may be using it

curl -fsS -m 2 http://127.0.0.1:8787/api/status >/dev/null || { echo "Start the server first: npm run dev"; exit 1; }
ready() { adb devices | awk '$2=="device"{print $1; exit}'; }
adb start-server >/dev/null 2>&1
[ node_modules/.package-lock.json -nt package-lock.json ] || npm ci --no-audit --no-fund
if [ -z "$(ready)" ]; then
  adb disconnect >/dev/null 2>&1 || true # clears a stale entry, but also drops a working one
  timeout 5 adb connect 127.0.0.1:5555 >/dev/null 2>&1 || true # an emulator that is already open
fi
if [ -z "$(ready)" ]; then
  emu=$(ls /mnt/c/Users/*/AppData/Local/Android/Sdk/emulator/emulator.exe 2>/dev/null | head -1)
  [ -n "$emu" ] || { echo "No Android device connected and no Windows emulator found."; exit 1; }
  echo "Starting the Rydkro emulator..."
  (cd "$(dirname "$emu")" && setsid "$emu" -avd Rydkro -no-boot-anim >/dev/null 2>&1 &)
fi
for _ in $(seq 60); do
  id=$(ready)
  [ -n "$id" ] && [ "$(adb -s "$id" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
  id=""
  sleep 3
done
[ -n "$id" ] || { echo "The emulator did not finish booting."; exit 1; }
adb -s "$id" reverse tcp:8787 tcp:8787 >/dev/null
adb -s "$id" reverse tcp:$port tcp:$port >/dev/null
EXPO_PUBLIC_API_URL=http://127.0.0.1:8787 exec npx expo start --localhost --port $port --android

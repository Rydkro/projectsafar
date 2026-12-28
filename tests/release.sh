#!/usr/bin/env bash
# Phones get an update when their build fits it, and otherwise a new build. Uses a stand-in for Expo.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail() { echo "$1"; exit 1; }
mkdir -p "$tmp/bin" "$tmp/app/certs"
cp -r .github "$tmp"
cp -r app/{app.config.js,eas.json,package.json,package-lock.json,assets,modules,src} "$tmp/app"
cd "$tmp"
echo test > app/certs/ota.pem
cat > bin/npx <<'STUB'
#!/usr/bin/env bash
case "$*" in
  *build:list*) cat "$tmp/builds" ;;
  *submit:list*) cat "$tmp/submissions" ;;
  *env:exec*) env $EXPO_ENV sh -c "$5" ;;
  *publish*) if [ -n "${REFUSED:-}" ]; then echo "$REFUSED"; exit 1; fi ;;&
  *) echo "STARTED $RELEASE_CHANNEL $*"; [ -z "${EAS_FAILS:-}" ] ;;
esac
STUB
cat > bin/sleep <<'STUB'
#!/usr/bin/env bash
echo WAITED
echo "$LATER" > "$tmp/$CHANGES"
STUB
echo 'echo "$MAIN"' > bin/gh
chmod +x bin/*
export tmp PATH="$tmp/bin:$PATH" RELEASE_CHANNEL=unset GITHUB_STEP_SUMMARY="$tmp/summary"
export GITHUB_SHA=ours GITHUB_REPOSITORY=a/b MAIN=ours
site=EXPO_PUBLIC_SITE_URL=https://www.example
export EXPO_ENV="EXPO_PUBLIC_API_URL=https://api.example $site GOOGLE_ANDROID_KEY=secret-key"
runtime() { env "$@" node -p 'require("./app/app.config.js").runtimeVersion'; }
now=$(runtime A=1)
build() { # status, runtime, commit
  echo "{\"id\":\"b1\",\"status\":\"$1\",\"runtime\":{\"version\":\"$2\"},\"gitCommitHash\":\"${3:-older}\"}"
}
submission() { echo "{\"status\":\"$1\",\"submittedBuild\":{\"id\":\"${2:-b1}\"}}"; }
release() { # builds, arguments
  echo "$1" > builds
  echo "${SENT:-[$(submission FINISHED)]}" > submissions
  timeout 20 bash .github/release.sh "${@:2}" 2>&1
}
check() { # what, builds, expected commands, arguments
  local got; got=$(release "$2" "${@:4}" | grep -E "STARTED|WAITED") || true
  [ "$got" = "$3" ] || fail "$1: $got"
}
fits="[$(build FINISHED "$now")]"
new="STARTED unset --yes eas-cli@28.5.0 build --platform android --profile preview --non-interactive"
store="STARTED unset --yes eas-cli@28.5.0 build --platform android --profile production --auto-submit --non-interactive"
submit="STARTED unset --yes eas-cli@28.5.0 submit --platform android --id b1 --profile production --non-interactive"
update="STARTED internal --yes eoas@3.2.9 publish --platform android --branch internal --nonInteractive"
part="STARTED production --yes eoas@3.2.9 publish --platform android --branch production --nonInteractive --rollout-percentage 10"
check "No build" '[]' "$new" preview internal
check "Store build" '[]' "$store" production production 10
check "Failed build" "[$(build ERRORED "$now"),$(build CANCELED "$now")]" "$new" preview internal
check "Other runtime" "[$(build FINISHED other)]" "$new" preview internal
check "Native change taken back" "[$(build FINISHED other),$(build FINISHED "$now")]" "$new" preview internal
check "Same runtime" "[$(build ERRORED other),$(build FINISHED "$now")]" "$update" preview internal
check "Part of the phones" "$fits" "$part" production production 10
grep -q "update for runtime $now to 10%" summary || fail "The summary must name the runtime"

CHANGES=builds LATER=$fits \
  check "Build still running" "[$(build IN_PROGRESS "$now")]" "WAITED"$'\n'"$update" preview internal
CHANGES=builds LATER="[$(build ERRORED "$now")]" \
  check "Running build that fails" "[$(build IN_QUEUE "$now")]" "WAITED"$'\n'"$new" preview internal

SENT="[$(submission FINISHED other),$(submission ERRORED)]" \
  check "Build that never reached the store" "[$(build FINISHED "$now" ours)]" "$submit" production production 10
SENT="[$(submission CANCELED)]" \
  check "Newer code than that build" "$fits" "$submit"$'\n'"$part" production production 10
SENT="[$(submission FINISHED),$(submission ERRORED)]" \
  check "Second try reached the store" "$fits" "$part" production production 10
CHANGES=submissions LATER="[$(submission FINISHED)]" SENT="[$(submission IN_PROGRESS),$(submission ERRORED)]" \
  check "Submission still running" "$fits" "WAITED"$'\n'"$part" production production 10
: > summary
SENT='[]' check "First build, uploaded by hand" "$fits" "$part" production production 10
grep -q "never submitted build b1" summary || fail "The summary must say that Expo never submitted the build"
if EAS_FAILS=1 release '[]' production production 10 >/dev/null; then fail "A failed store build must stop the release"; fi
grep -q "eas submit --platform android --latest --profile production" summary || fail "The summary must say how to submit the build"

stops() { # what, expected message, builds
  local out; if out=$(release "$3" preview internal); then fail "$1 must stop the release"; fi
  [[ $out == *"$2"* && $out != *STARTED* && $out != *secret-key* ]] || fail "$1: $out"
}
stops "An Expo error" "not signed in" "not signed in"
MAIN=newer stops "Newer code on main" "main has moved on" "$fits"
EXPO_ENV="EXPO_PUBLIC_API_URL=https://api.example $site GOOGLE_IOS_KEY=secret-key" stops "A missing map key" "GOOGLE_ANDROID_KEY: is not set" "$fits"
EXPO_ENV="$site GOOGLE_ANDROID_KEY=secret-key" stops "A missing address" "EXPO_PUBLIC_API_URL: is not set" "$fits"
EXPO_ENV="EXPO_PUBLIC_API_URL=https://api.example GOOGLE_ANDROID_KEY=secret-key" stops "A missing website" "EXPO_PUBLIC_SITE_URL: is not set" "$fits"
REFUSED="A progressive rollout is already active for branch" stops "An update that only a part has" "everyone or undo for $now" "$fits"
REFUSED="Server is down" stops "A refused update" "Server is down" "$fits"
mv app/certs/ota.pem kept
stops "A missing certificate" "ota.pem is missing" "$fits"
mv kept app/certs/ota.pem

same() { [ "$(runtime A=1)" = "$now" ] || fail "$1 must not change the runtime"; }
differs() { [ "$(runtime A=1)" != "$now" ] || fail "$1 must change the runtime"; }
[ "$(runtime GOOGLE_ANDROID_KEY=x LOCAL_HTTP=1 RELEASE_CHANNEL=production OTA_URL=http://x GOOGLE_SERVICES_FILE=x)" = "$now" ] ||
  fail "Settings must not change the runtime"
echo "// changed" >> app/src/Native.tsx; same "A change in src/"
module=app/modules/rider-alert/android
mkdir -p "$module/build"; echo x > "$module/build/x"; same "Files made by a build"
sed -i 's/$/\r/' app/app.config.js "$module/build.gradle"; same "Windows line endings"
sed -i 's/\r$//' app/app.config.js "$module/build.gradle"
cp "$module/build.gradle" kept; echo "// changed" >> "$module/build.gradle"; differs "A file in modules/"
cp kept "$module/build.gradle"; same "The change taken back"
mkdir app/patches; echo x > app/patches/x.patch; differs "A patch"
rm -r app/patches; same "The patch taken back"
cp app/package.json kept
sed -i 's/"expo": {$/&"autolinking":{"exclude":["x"]},/' app/package.json; differs "expo.autolinking"
sed -i 's/"version": "/&9/' kept; cp kept app/package.json; same "The version in package.json"
echo x > app/plugin.js; cp app/app.config.js kept; sed -i 's|"expo-font",|&"./plugin.js",|' app/app.config.js; now=$(runtime A=1)
echo y > app/plugin.js; differs "A file named in the config"
cp kept app/app.config.js; now=$(runtime A=1)
sed -i '/"node_modules\/expo-updates": {/{n;s/"version": ".*"/"version": "0.0.1"/}' app/package-lock.json; differs "A package version"
echo "Store release passed"

#!/usr/bin/env bash
# Brings the app's code to phones: release.sh PROFILE CHANNEL [PERCENT]
# As an update from our own server if the newest build has the same runtimeVersion (app/app.config.js), or else as a
# new build. PERCENT of the phones get the update first. For each store in app/eas.json; GitHub runs it on main.
set -euo pipefail
shopt -s inherit_errexit # Or an Expo error inside next_step would not stop it
cd "$(dirname "$0")/../app"
profile=$1 channel=$2 percent=${3:-}
eas() { npx --yes eas-cli@28.5.0 "$@" --non-interactive; }
# With the settings a build gets from Expo. Without the map key an update would take the map from every phone
in_env() { eas env:exec "$profile" "export EAS_BUILD_PROFILE=$profile RELEASE_CHANNEL=$channel; $1"; }
say() { echo "$1" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"; }
stop() { say "$1"; exit 1; }
# Prints wait, build, submit or update, then the newest build's ID, commit, runtime and number of tries to submit it
next_step() {
  local builds submissions='[]'
  builds=$(eas build:list --platform "$platform" --build-profile "$profile" --limit 20 --json)
  if [ "$profile" = production ]; then submissions=$(eas submit:list --platform "$platform" --limit 50 --json); fi
  printf '[%s,%s]' "$builds" "$submissions" | node -e '
    const [builds, submissions] = JSON.parse(require("fs").readFileSync(0));
    const failed = ({ status }) => /ERRORED|CANCEL/.test(status);
    const done = ({ status }) => status === "FINISHED";
    // Only the newest: when a native change is taken back, phones that have it need a new build too
    const build = builds.find((build) => !failed(build));
    const tries = submissions.filter((one) => one.submittedBuild?.id === build?.id);
    let step = "update";
    if (!build) step = "build";
    // A phone ignores updates older than its build, so one sent now would be lost for people who install this build
    else if (!done(build)) step = "wait";
    else if (build.runtime?.version !== process.argv[1]) step = "build";
    else if (tries.length && !tries.some(done)) step = tries.every(failed) ? "submit" : "wait";
    console.log(step, build?.id ?? "-", build?.gitCommitHash ?? "-", build?.runtime?.version ?? "none", tries.length);
  ' "$runtime"
}
runtime=$(node -p 'require("./app.config.js").runtimeVersion')
for platform in $(node -p 'Object.keys(require("./eas.json").submit.production).join(" ")'); do
  # sh prints the name and this text, never the value
  missing="is not set on Expo for $profile"
  in_env ": \"\${EXPO_PUBLIC_API_URL:?$missing}\" \"\${EXPO_PUBLIC_SITE_URL:?$missing}\" \"\${GOOGLE_${platform^^}_KEY:?$missing}\" && node -e 'require(\"./app.config.js\")'"
  while :; do
    next=$(next_step)
    read -r step id commit newest tries <<< "$next"
    [ "$step" = wait ] || break
    echo "$platform, $profile: waiting for Expo to finish build $id"
    sleep 60 # shortcut: no limit of its own, the job's timeout on GitHub ends it
  done
  # After a wait, another run may be sending newer code
  if [ -n "${GITHUB_SHA:-}" ]; then
    main=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha) || stop "Not sent: could not ask GitHub for the newest commit."
    [ "$main" = "$GITHUB_SHA" ] || stop "Not sent: main has moved on, and the run of the newest commit sends the app."
  fi
  if [ "$step" = build ]; then
    say "$platform, $profile: building the app for runtime $runtime, because the newest build has $newest"
    if [ "$profile" != production ]; then
      eas build --platform "$platform" --profile "$profile"
    else
      eas build --platform "$platform" --profile "$profile" --auto-submit ||
        stop "The build failed or did not reach the store. Fix what the log says and run this job again: it builds again, or submits the finished build. But if the log shows no submission, run in app/: eas submit --platform $platform --latest --profile production. A re-run would then only send an update."
    fi
    continue
  fi
  if [ "$step" = submit ]; then
    say "$platform, $profile: build $id never reached the store, so it is submitted again"
    eas submit --platform "$platform" --id "$id" --profile "$profile" ||
      stop "The store did not get build $id. Fix what the log says and run this job again. If it is in the store already, uploaded by hand, raise version in app/app.config.js for a new build."
    [ "$commit" != "${GITHUB_SHA:-}" ] || continue # It has this code already
  elif [ "$profile" = production ] && [ "$tries" = 0 ]; then
    say "Expo never submitted build $id. If you did not upload it to the store by hand, run in app/: eas submit --platform $platform --id $id --profile production"
  fi
  say "$platform, $profile: sending an update for runtime $runtime${percent:+ to $percent% of the phones}"
  if ! out=$(in_env "npx --yes eoas@3.2.9 publish --platform $platform --branch $channel --nonInteractive${percent:+ --rollout-percentage $percent}" 2>&1); then
    if [[ $out == *"rollout is already active"* ]]; then
      stop "Not sent: only a part of the phones has the last update. Run the workflow \"Update for phones\" with everyone or undo for $runtime, then this job again."
    fi
    echo "$out"
    stop "The update for runtime $runtime was not sent."
  fi
  echo "$out"
done

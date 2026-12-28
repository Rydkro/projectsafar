#!/usr/bin/env bash
# All that GitHub's SSH key can do on the server. In ~/.ssh/authorized_keys, on one line:
#   command="bash /home/ubuntu/projectsafar/prod/receive.sh",restrict ssh-ed25519 ...
# It accepts these, and nothing else:
#   deploy COMMIT sandbox|live   with the gzipped image rydkro-test-api on stdin
#   ota everyone|undo ID         passed on to prod/ota.sh
# GitHub's logs are public, so the details stay in prod/deploy.log on the server.
set -euo pipefail

refuse() { echo "$1"; exit "${2:-1}"; }

# Starts the loaded image. Nothing is printed to GitHub (3) before the end: with the connection gone, that would end it.
release() {
  local code=0 line running warning=
  echo "== $(date) $commit $mode"
  { docker tag rydkro-test-api:latest "rydkro-$mode-api:latest" &&
    bash prod/start.sh --no-build $([ "$mode" = sandbox ] || echo --live); } || code=$?
  line=$(tail -n 1 prod/deploy.log)
  case $line in
    "Rydkro ("* | "Running, but "* | "The new version did not start"* | "The API did not start"* | "The backup failed"* | "Not started.") ;;
    *) line="prod/start.sh ended with code $code." ;; # Anything else could be a line of the API's log
  esac
  if [ $code = 0 ]; then
    echo "$commit $mode" > prod/.deployed.part
    mv prod/.deployed.part prod/.deployed
    bash prod/ota.sh up || warning="WARNING: the update server for phones did not start. Run bash prod/ota.sh up on the server."
    docker image prune -f || true
  else
    # Files and image go back together, or the next manual start would run the old image with the new compose.yaml.
    # If the new image is the one that runs, or none does, both stay new.
    running=$(docker inspect -f '{{.Image}}' "rydkro-$mode-api-1") || running=
    if [ -n "$running" ] && [ "$running" != "$(docker image inspect -f '{{.Id}}' rydkro-test-api:latest)" ]; then
      docker tag "$running" "rydkro-$mode-api:latest" && git checkout -q --detach "$before" || true
    fi
    warning="Details are in prod/deploy.log on the server."
  fi
  echo "$line${warning:+$'\n'$warning}" >&3 || true
  return $code
}

# In a function, so that bash has read all of it before the checkout replaces this file
main() {
  cd "$(dirname "$0")/.."
  local asked=${SSH_ORIGINAL_COMMAND:-} commit mode deployed was before loaded
  if [[ $asked =~ ^ota\ (everyone|undo)\ ([0-9a-f]{12})$ ]]; then
    bash prod/ota.sh "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" </dev/null
    return
  fi
  [[ $asked =~ ^deploy\ ([0-9a-f]{40})\ (sandbox|live)$ ]] || refuse "This key can only deploy." 2
  commit=${BASH_REMATCH[1]} mode=${BASH_REMATCH[2]}

  exec 9> prod/.lock
  flock -w 900 9 || refuse "Another deploy is still running after 15 minutes."
  [ "$(sed -n 's/^CASHFREE_MODE=//p' prod/.env | tail -1)" = "$mode" ] || refuse "This server does not run $mode, as prod/.env says."

  git fetch -q origin main
  git merge-base --is-ancestor "$commit" origin/main 2>/dev/null || refuse "$commit is not on main."
  if [ -f prod/.deployed ]; then
    read -r deployed was < prod/.deployed
    git merge-base --is-ancestor "$deployed" "$commit" ||
      refuse "$commit is older than $deployed, which is deployed. To go back, revert on main, or remove prod/.deployed on the server first."
    # The files here are compared too: after a failed deploy the newer version may be the one that runs.
    # Sandbox and live are separate services, so a change of mode always deploys. A failed one may have stopped the other
    local code=(api app core prod .dockerignore)
    if [ "$was" = "$mode" ] && [ -n "$(docker ps -q -f "name=^rydkro-$mode-api-1$")" ] &&
      git diff --quiet "$deployed" "$commit" -- "${code[@]}" && git diff --quiet "$commit" -- "${code[@]}"; then
      echo "The server's code is the same as in $deployed, so nothing was restarted."
      cat >/dev/null # Or sending the image would fail
      return
    fi
  fi
  [ -z "$(git status --porcelain --untracked-files=no)" ] ||
    refuse "Files were changed on the server, so nothing was deployed. See git status there."

  # The name is checked, or an image without it would start the one of the last deploy again
  loaded=$(gunzip | docker load | grep '^Loaded') && [ "$loaded" = "Loaded image: rydkro-test-api:latest" ] ||
    refuse "The image did not arrive whole, so nothing was deployed."
  before=$(git rev-parse HEAD)
  git checkout -q --detach "$commit"
  (umask 077; touch prod/deploy.log)
  # Its own process group, so it finishes, and keeps the lock, whatever happens to the connection
  set -m
  release 3>&1 >> prod/deploy.log 2>&1 </dev/null &
  wait $!
}
main; exit

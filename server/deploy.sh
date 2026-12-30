#!/bin/bash
# Deploys the room server from CI (.github/workflows/test.yml, the rooms-deploy job): `deploy.sh live` for the site's,
# `deploy.sh test` for the one the PR previews share. Does nothing when that version is already there. Compared with what is deployed, not with the last push, so a change whose own run failed goes out with the next.
# Reads CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and ROOMS_SUBDOMAIN (the account's workers.dev subdomain).
set -euo pipefail
cd "$(dirname "$0")"

case "${1:-}" in
  live) mode=production name=chess-replay-rooms ;;
  test) mode=preview name=chess-replay-rooms-test ;;
  *) echo "usage: deploy.sh live|test" >&2; exit 1 ;;
esac

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  if [ "$1" = live ] && [ -n "${ROOMS_SUBDOMAIN:-}" ]; then
    echo "::error::CLOUDFLARE_API_TOKEN is missing: the room server can't be deployed"
    exit 1
  fi
  # a fork's PR has no secrets, and before the account is set up nobody has: neither may hold the page's deploy
  echo "::notice::No Cloudflare token: the room server is not deployed"
  exit 0
fi
[ -n "${ROOMS_SUBDOMAIN:-}" ] || { echo "::error::ROOMS_SUBDOMAIN is not set"; exit 1; }

# a commit's version of the server: what is deployed, without its tests and this script (a deploy cuts every live
# connection, so it isn't done for those)
version() { git ls-tree --full-tree "$1:server" | grep -vE $'\t(test|deploy\\.sh)$' | git hash-object --stdin; }
SERVER_VERSION=$(version HEAD)
export SERVER_VERSION CF_SEND_TELEMETRY=false
# on a pull request HEAD is it merged into main, and HEAD^1 is main; on main HEAD^1 is the commit before (of several pushed
# at once, only the last is compared). none: this commit adds the server
before=$(version HEAD^1 2>/dev/null) || before=none

if [ "$1" = live ]; then
  # an old run, or an old one's jobs run again, must not put an old server back
  git fetch --quiet --depth=1 origin main
  newest=$(version FETCH_HEAD)
  if [ "$newest" != "$SERVER_VERSION" ]; then
    echo "::notice::main has another room server by now: this one is not deployed"
    exit 0
  fi
fi

# the server's answer to /version: its version, and the HTTP status (000 for none)
# (tried again here, not by curl, which would put a failed try's page before the answer, and wait as long as it is told to)
ask() {
  local try
  for try in 1 2 3; do
    [ "$try" = 1 ] || sleep 3
    ask_once
    case "$status" in 200 | 404) return ;; esac
  done
}
ask_once() {
  local answer
  answer=$(curl -sS --max-time 10 -w '\n%{http_code}' "https://$name.$ROOMS_SUBDOMAIN.workers.dev/version") || true
  status=${answer##*$'\n'} there=${answer%$'\n'*}
}
ask
if [ "$status" = 200 ] && [ "$there" = "$SERVER_VERSION" ]; then
  echo "$name is already at $SERVER_VERSION"
  exit 0
fi
if [ "$1" = test ] && [ "$status" != 404 ] && [ "$before" = "$SERVER_VERSION" ]; then
  echo "This pull request doesn't change the room server"
  exit 0
fi
# 404: never deployed. Anything else is a server that is down or past its daily limit, which must not hold a push of the
# page that has nothing to do with it
if [ "$status" != 200 ] && [ "$status" != 404 ] && [ "$before" = "$SERVER_VERSION" ]; then
  echo "::warning::$name doesn't answer (HTTP $status), and this push doesn't change it: left as it is"
  exit 0
fi

env -u CLOUDFLARE_API_TOKEN npx cf build --mode "$mode"
npx cf deploy --prebuilt --mode "$mode"
# by the clock, not a number of tries: a new address can refuse at once until its certificate is there (half a minute, the
# first time), while a server that hangs takes 10 s a try, and must not outlast the job's 10 minutes unexplained
end=$(($(date +%s) + 240))
while :; do
  ask_once
  if [ "$status" = 200 ] && [ "$there" = "$SERVER_VERSION" ]; then
    echo "$name is at $SERVER_VERSION"
    exit 0
  fi
  [ "$(date +%s)" -lt "$end" ] || break
  sleep 3
done
echo "::error::$name was deployed but doesn't answer with version $SERVER_VERSION"
exit 1

#!/bin/bash
# Deploys the room server from CI (.github/workflows/test.yml, the rooms-deploy job): `deploy.sh live` for the site's,
# `deploy.sh test` for the one the PR previews share. Does nothing when that version (server/'s git tree) is already
# there. Compared with what is deployed, not with the last push, so a change whose own run failed goes out with the next.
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

SERVER_VERSION=$(git rev-parse HEAD:server)
export SERVER_VERSION CF_SEND_TELEMETRY=false
if [ "$1" = live ]; then
  # an old run, or an old one's jobs run again, must not put an old server back
  git fetch --quiet --depth=1 origin main
  if [ "$(git rev-parse FETCH_HEAD:server)" != "$SERVER_VERSION" ]; then
    echo "::notice::main has a newer room server: this one is not deployed"
    exit 0
  fi
elif git diff --quiet HEAD^1 HEAD -- .; then
  # HEAD is the PR merged into main, HEAD^1 is main
  echo "This pull request doesn't change the room server"
  exit 0
fi

deployed() { curl -fsS --max-time 10 "https://$name.$ROOMS_SUBDOMAIN.workers.dev/version" 2>/dev/null || true; }
if [ "$(deployed)" = "$SERVER_VERSION" ]; then
  echo "$name is already at $SERVER_VERSION"
  exit 0
fi

env -u CLOUDFLARE_API_TOKEN npx cf build --mode "$mode"
npx cf deploy --prebuilt --mode "$mode"
for _ in $(seq 20); do
  if [ "$(deployed)" = "$SERVER_VERSION" ]; then
    echo "$name is at $SERVER_VERSION"
    exit 0
  fi
  sleep 3
done
echo "::error::$name was deployed but doesn't answer with version $SERVER_VERSION"
exit 1

#!/usr/bin/env bash
# Deploys origin/main on this server: pull, install, migrate the database, build the API
# and the web app, restart both under PM2 and check they answer. Run by GitHub Actions
# over SSH on every push to main (see docs/DEPLOYMENT.md), or by hand as root.
#
# Nothing is restarted until everything has built, so a failed build leaves the running
# site untouched. Settings can be overridden in <repo>/.deploy.env (not committed).
set -Eeuo pipefail

die() {
  printf 'Deployment failed: %s\n' "$*" >&2
  exit 1
}
step() { printf '\n==> %s\n' "$*"; }

# The checkout this script lives in; no hard-coded site folder.
APP_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd)"

DEPLOY_BRANCH="main"
WEB_PM2_NAME="gifs-web"
API_PM2_NAME="gifs-api"
WEB_PORT="3100"
API_PORT="4000"
NODE_MAJOR="22"
# Set to "false" in .deploy.env to deploy the web app only.
DEPLOY_API="true"
# shellcheck source=/dev/null
[[ -f "$APP_DIR/.deploy.env" ]] && source "$APP_DIR/.deploy.env"

[[ "$(id -u)" -eq 0 ]] || die "run this script as root; the PM2 processes are owned by root"

# Node: root's nvm if present, otherwise whatever is on PATH (e.g. aaPanel's Node manager).
export NVM_DIR="${NVM_DIR:-/root/.nvm}"
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  # shellcheck source=/dev/null
  source "$NVM_DIR/nvm.sh"
  nvm use "$NODE_MAJOR" --silent >/dev/null || die "Node $NODE_MAJOR is not installed in nvm"
fi
# SSH forced commands get a minimal PATH; add the usual global bin folders.
export PATH="$PATH:/usr/local/bin:/www/server/nodejs/bin"

for cmd in git node pnpm pm2 flock curl; do
  command -v "$cmd" >/dev/null || die "$cmd is not installed or not on PATH"
done

cd "$APP_DIR"
[[ "$(git branch --show-current)" == "$DEPLOY_BRANCH" ]] || die "$APP_DIR is not on $DEPLOY_BRANCH"

exec 9>/run/lock/gifs-deploy.lock
flock -w 900 9 || die "timed out waiting for another deployment"

step "Fetching origin/$DEPLOY_BRANCH in $APP_DIR"
git fetch --prune origin "$DEPLOY_BRANCH"
local_sha="$(git rev-parse HEAD)"
remote_sha="$(git rev-parse "origin/$DEPLOY_BRANCH")"
# The commit each running build was made from. A manual `git pull` moves HEAD without
# rebuilding, so the checkout alone can't tell whether a rebuild is needed.
WEB_MARKER="$APP_DIR/.deployed-web-sha"
API_MARKER="$APP_DIR/.deployed-api-sha"
web_built="$(cat "$WEB_MARKER" 2>/dev/null || true)"
api_built="$(cat "$API_MARKER" 2>/dev/null || true)"

need_api=false
[[ "$DEPLOY_API" == "true" && "$api_built" != "$remote_sha" ]] && need_api=true
need_web=false
[[ "$web_built" != "$remote_sha" ]] && need_web=true

if [[ "$local_sha" == "$remote_sha" && "$need_api" == false && "$need_web" == false ]]; then
  printf 'Already up to date at %s\n' "$local_sha"
  exit 0
fi

if [[ "$local_sha" != "$remote_sha" ]]; then
  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    git status --short --untracked-files=no >&2
    die "files were edited on the server (listed above); commit them to GitHub or run 'git checkout -- <file>' first"
  fi
  git merge-base --is-ancestor HEAD "origin/$DEPLOY_BRANCH" ||
    die "the server checkout has commits that are not on origin/$DEPLOY_BRANCH; refusing to overwrite them"
  step "Updating ${local_sha:0:7} -> ${remote_sha:0:7}"
  git log --oneline "HEAD..origin/$DEPLOY_BRANCH" | head -20
  git merge --ff-only "origin/$DEPLOY_BRANCH"
fi

step "Installing dependencies"
pnpm install --frozen-lockfile

# Build everything before touching the running processes.
if [[ "$need_api" == true ]]; then
  [[ -f apps/api/.env ]] || die "apps/api/.env is missing"
  step "Building API"
  pnpm exec turbo run build --filter=@obgyn/api
fi
if [[ "$need_web" == true ]]; then
  step "Building web"
  pnpm exec turbo run build --filter=@obgyn/web
fi

wait_for() { # name url
  for _ in {1..30}; do
    curl --fail --silent --output /dev/null "$2" && return 0
    sleep 2
  done
  pm2 logs "$1" --lines 50 --nostream >&2 || true
  die "$1 did not become healthy at $2"
}

if [[ "$need_api" == true ]]; then
  step "Applying database migrations"
  pnpm --filter @obgyn/api db:deploy ||
    die "database migration failed; the old API is still running. See docs/DEPLOYMENT.md (failed migrations)"
  step "Restarting $API_PM2_NAME"
  pm2 restart "$API_PM2_NAME" --update-env
  wait_for "$API_PM2_NAME" "http://127.0.0.1:$API_PORT/health"
  git rev-parse HEAD > "$API_MARKER"
fi

if [[ "$need_web" == true ]]; then
  step "Restarting $WEB_PM2_NAME"
  PORT="$WEB_PORT" pm2 restart "$WEB_PM2_NAME" --update-env
  wait_for "$WEB_PM2_NAME" "http://127.0.0.1:$WEB_PORT/en"
  git rev-parse HEAD > "$WEB_MARKER"
fi

pm2 save >/dev/null 2>&1 || true
printf '\nDeployment succeeded at %s (%s)\n' "$(git rev-parse --short HEAD)" "$(git log -1 --format=%s)"

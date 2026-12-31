#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# Waters Auto-Deploy Watcher for Linux
# Watches repository files and automatically rebuilds & redeploys when changes
# happen (debounced + locked). Uses inotifywait if installed, otherwise falls
# back to a lightweight SHA-256 polling loop.
#
# Usage:
#   ./deploy/linux/auto-deploy.sh          # run continuously
#   ./deploy/linux/auto-deploy.sh --once   # run a single deploy and exit
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
APP_DIR="${APP_DIR:-/opt/waters}"
ENV_DIR="${ENV_DIR:-/etc/waters}"
SERVICE_NAME="${SERVICE_NAME:-waters}"
PORT="${PORT:-5000}"
DEBOUNCE_SECONDS="${DEBOUNCE_SECONDS:-3}"
POLL_INTERVAL="${POLL_INTERVAL:-5}"
LOCK_FILE="${LOCK_FILE:-/tmp/waters-autodeploy.lock}"
STATE_DIR="${STATE_DIR:-/tmp/waters-autodeploy-state}"
SYNC_ENV="${SYNC_ENV:-false}"

mkdir -p "${STATE_DIR}"

log() {
  printf '[%s] [auto-deploy] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

compute_hash() {
  local target="$1"
  if [ ! -e "${target}" ]; then
    echo "missing"
    return
  fi
  find "${target}" -type f \
    -not -path '*/node_modules/*' \
    -not -path '*/dist/*' \
    -not -path '*/bin/*' \
    -not -path '*/obj/*' \
    -not -path '*/.git/*' \
    -not -path '*/.vite*' \
    -printf '%p %T@ %s\n' 2>/dev/null \
    | sort \
    | sha256sum \
    | awk '{print $1}'
}

deploy_once() {
  local reason="${1:-manual}"
  local force_all="${2:-false}"

  exec 9>"${LOCK_FILE}"
  if ! flock -n 9; then
    log "Another deploy is already running; skipping."
    return 0
  fi

  local client_hash server_hash env_hash
  client_hash="$(compute_hash "${REPO_ROOT}/client")"
  server_hash="$(compute_hash "${REPO_ROOT}/server/Waters.Api")"
  env_hash="$(sha256sum "${REPO_ROOT}/.env" 2>/dev/null | awk '{print $1}' || echo "none")"

  local prev_client prev_server prev_env
  prev_client="$(cat "${STATE_DIR}/client.hash" 2>/dev/null || echo "")"
  prev_server="$(cat "${STATE_DIR}/server.hash" 2>/dev/null || echo "")"
  prev_env="$(cat "${STATE_DIR}/env.hash" 2>/dev/null || echo "")"

  local build_client=false
  local build_server=false
  local restart_service=false

  if [ "${force_all}" = "true" ] || [ "${client_hash}" != "${prev_client}" ]; then
    build_client=true
  fi
  if [ "${force_all}" = "true" ] || [ "${server_hash}" != "${prev_server}" ]; then
    build_server=true
    restart_service=true
  fi
  if [ "${SYNC_ENV}" = "true" ] && [ "${env_hash}" != "${prev_env}" ] && [ -f "${REPO_ROOT}/.env" ]; then
    sudo mkdir -p "${ENV_DIR}"
    sudo cp "${REPO_ROOT}/.env" "${ENV_DIR}/waters.env"
    sudo chmod 600 "${ENV_DIR}/waters.env"
    log "Synced .env -> ${ENV_DIR}/waters.env"
    restart_service=true
  fi

  if [ "${build_client}" = "false" ] && [ "${build_server}" = "false" ] && [ "${restart_service}" = "false" ]; then
    return 0
  fi

  log "Change detected (${reason}) — client=${build_client} server=${build_server} restart=${restart_service}"

  if [ "${build_client}" = "true" ]; then
    log "Building React SPA..."
    (cd "${REPO_ROOT}/client" && npm run build)
    sudo mkdir -p "${APP_DIR}/wwwroot"
    sudo rsync -a --delete "${REPO_ROOT}/client/dist/" "${APP_DIR}/wwwroot/"
    sudo chown -R waters:waters "${APP_DIR}/wwwroot"
    echo "${client_hash}" > "${STATE_DIR}/client.hash"
    log "Frontend deployed to ${APP_DIR}/wwwroot"
  fi

  if [ "${build_server}" = "true" ]; then
    log "Publishing .NET 8 backend..."
    local stage_dir
    stage_dir="$(mktemp -d)"
    (
      cd "${REPO_ROOT}"
      dotnet publish server/Waters.Api/Waters.Api.csproj \
        --configuration Release \
        --output "${stage_dir}/publish" \
        /p:UseAppHost=false
    )
    sudo mkdir -p "${APP_DIR}"
    # Preserve wwwroot when syncing backend binaries
    sudo rsync -a --delete --exclude='wwwroot' "${stage_dir}/publish/" "${APP_DIR}/"
    sudo chown -R waters:waters "${APP_DIR}"
    rm -rf "${stage_dir}"
    echo "${server_hash}" > "${STATE_DIR}/server.hash"
    log "Backend deployed to ${APP_DIR}"
  fi

  if [ "${restart_service}" = "true" ]; then
    log "Restarting ${SERVICE_NAME}.service..."
    sudo systemctl restart "${SERVICE_NAME}"
    sleep 2
    if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
      log "Health check PASSED on http://127.0.0.1:${PORT}/api/health"
    else
      log "WARNING: Health check failed! Inspect: sudo journalctl -u ${SERVICE_NAME} -n 50"
    fi
  fi

  echo "${env_hash}" > "${STATE_DIR}/env.hash"
  log "Deploy finished cleanly."
}

if [ "${1:-}" = "--once" ]; then
  deploy_once "cli --once" "true"
  exit 0
fi

# Initial baseline snapshot (do not trigger unnecessary rebuild if state already exists)
if [ ! -f "${STATE_DIR}/client.hash" ] && [ ! -f "${STATE_DIR}/server.hash" ]; then
  log "Recording initial file state..."
  compute_hash "${REPO_ROOT}/client" > "${STATE_DIR}/client.hash"
  compute_hash "${REPO_ROOT}/server/Waters.Api" > "${STATE_DIR}/server.hash"
  sha256sum "${REPO_ROOT}/.env" 2>/dev/null | awk '{print $1}' > "${STATE_DIR}/env.hash" || echo "none" > "${STATE_DIR}/env.hash"
fi

if command -v inotifywait >/dev/null 2>&1; then
  log "Watching ${REPO_ROOT} with inotifywait (debounce=${DEBOUNCE_SECONDS}s)..."
  while true; do
    inotifywait -qq -r \
      -e modify,create,delete,move \
      --exclude '(node_modules|dist|bin|obj|\.git|\.vite)' \
      "${REPO_ROOT}/client" "${REPO_ROOT}/server/Waters.Api" 2>/dev/null || sleep 2
    sleep "${DEBOUNCE_SECONDS}"
    deploy_once "inotify" "false" || log "Deploy failed; keeping watcher alive."
  done
else
  log "inotifywait not found — watching ${REPO_ROOT} via polling every ${POLL_INTERVAL}s..."
  log "(Tip: sudo apt-get install -y inotify-tools for instant detection)"
  while true; do
    sleep "${POLL_INTERVAL}"
    deploy_once "poll" "false" || log "Deploy failed; keeping watcher alive."
  done
fi

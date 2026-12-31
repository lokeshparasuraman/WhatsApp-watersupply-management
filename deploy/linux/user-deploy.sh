#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# Waters Sudo-Free User-Space Deploy & Auto-Deploy Watcher (Linux)
# Runs completely under the current user (no sudo, no /opt, no /etc required).
#
# Usage:
#   ./deploy/linux/user-deploy.sh start    # build & start app on PORT (default 4000)
#   ./deploy/linux/user-deploy.sh watch    # start app + auto-redeploy on file changes
#   ./deploy/linux/user-deploy.sh stop     # stop running app
#   ./deploy/linux/user-deploy.sh status   # show app status & health check
#   ./deploy/linux/user-deploy.sh logs     # tail live app logs
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
export PATH="${HOME}/.dotnet:${HOME}/.dotnet/tools:/usr/local/share/dotnet:/usr/share/dotnet:${PATH}"
export DOTNET_ROOT="${DOTNET_ROOT:-${HOME}/.dotnet}"
APP_DIR="${APP_DIR:-${HOME}/waters-app}"
PORT="${PORT:-5000}"
HOST="${HOST:-0.0.0.0}"
DEBOUNCE_SECONDS="${DEBOUNCE_SECONDS:-3}"
POLL_INTERVAL="${POLL_INTERVAL:-5}"
PID_FILE="${APP_DIR}/waters.pid"
LOG_FILE="${APP_DIR}/waters.log"
LOCK_FILE="${APP_DIR}/deploy.lock"
STATE_DIR="${APP_DIR}/.state"

mkdir -p "${APP_DIR}" "${STATE_DIR}"

log() {
  printf '[%s] [waters-deploy] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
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
    -not -name '*.tsbuildinfo' \
    -not -name '*.log' \
    -not -name '*.tmp' \
    -not -name '*.swp' \
    -printf '%p %T@ %s\n' 2>/dev/null \
    | sort \
    | sha256sum \
    | awk '{print $1}'
}

is_running() {
  if command -v pm2 >/dev/null 2>&1; then
    local pmid
    pmid="$(pm2 pid waters-server 2>/dev/null | head -n 1 | tr -d '[:space:]' || true)"
    if [ -n "${pmid}" ] && [ "${pmid}" != "0" ] && kill -0 "${pmid}" 2>/dev/null; then
      return 0
    fi
  fi
  if [ -f "${PID_FILE}" ]; then
    local pid
    pid="$(cat "${PID_FILE}" 2>/dev/null || true)"
    if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

stop_app() {
  if is_running; then
    local pid
    pid="$(cat "${PID_FILE}")"
    log "Stopping Waters (PID ${pid})..."
    kill "${pid}" 2>/dev/null || true
    for _ in $(seq 1 20); do
      if ! kill -0 "${pid}" 2>/dev/null; then
        break
      fi
      sleep 0.25
    done
    if kill -0 "${pid}" 2>/dev/null; then
      kill -9 "${pid}" 2>/dev/null || true
    fi
  fi
  rm -f "${PID_FILE}"
}

start_app() {
  if [ -f "${REPO_ROOT}/.env" ]; then
    cp -f "${REPO_ROOT}/.env" "${APP_DIR}/.env"
    chmod 600 "${APP_DIR}/.env" 2>/dev/null || true
  fi
  # If managed by PM2, restart cleanly via PM2 so two processes never fight for PORT
  if command -v pm2 >/dev/null 2>&1 && pm2 describe waters-server >/dev/null 2>&1; then
    log "Restarting waters-server via PM2..."
    pm2 restart waters-server --update-env >/dev/null
    sleep 2
    if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
      log "UP & HEALTHY (PM2) -> http://127.0.0.1:${PORT}"
    else
      log "WARNING: Health check not ready yet. Check: pm2 logs waters-server"
    fi
    return 0
  fi
  stop_app
  if [ ! -f "${APP_DIR}/Waters.Api.dll" ]; then
    log "ERROR: ${APP_DIR}/Waters.Api.dll not found. Run build first."
    exit 1
  fi
  log "Starting Waters on http://${HOST}:${PORT} ..."
  (
    cd "${APP_DIR}"
    export ASPNETCORE_ENVIRONMENT=Production
    export HOST="${HOST}"
    export PORT="${PORT}"
    export DOTNET_EnableDiagnostics=0
    export DOTNET_CLI_TELEMETRY_OPTOUT=1
    nohup dotnet "${APP_DIR}/Waters.Api.dll" >>"${LOG_FILE}" 2>&1 9>&- &
    echo $! > "${PID_FILE}"
  )
  sleep 2
  if is_running && curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    log "UP & HEALTHY (PID $(cat "${PID_FILE}")) -> http://10.10.10.50:${PORT}"
  else
    log "WARNING: Health check not ready yet. Check logs: ${LOG_FILE}"
    tail -n 15 "${LOG_FILE}" 2>/dev/null || true
  fi
}

deploy_if_changed() {
  local force="${1:-false}"
  exec 9>"${LOCK_FILE}"
  if ! flock -n 9; then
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
  local need_restart=false

  if [ "${force}" = "true" ] || [ "${client_hash}" != "${prev_client}" ]; then
    build_client=true
  fi
  if [ "${force}" = "true" ] || [ "${server_hash}" != "${prev_server}" ]; then
    build_server=true
    need_restart=true
  fi
  if [ "${env_hash}" != "${prev_env}" ]; then
    need_restart=true
  fi

  if [ "${build_client}" = "false" ] && [ "${build_server}" = "false" ] && [ "${need_restart}" = "false" ]; then
    return 0
  fi

  log "Deploying (client=${build_client} server=${build_server} restart=${need_restart})..."

  if [ "${build_client}" = "true" ]; then
    log "Building React SPA..."
    if ! (cd "${REPO_ROOT}/client" && npm run build); then
      log "ERROR: Frontend build failed."
      exec 9>&-
      return 1
    fi
    mkdir -p "${APP_DIR}/wwwroot"
    rsync -a --delete "${REPO_ROOT}/client/dist/" "${APP_DIR}/wwwroot/"
    client_hash="$(compute_hash "${REPO_ROOT}/client")"
    echo "${client_hash}" > "${STATE_DIR}/client.hash"
    log "Frontend updated in ${APP_DIR}/wwwroot"
  fi

  if [ "${build_server}" = "true" ]; then
    log "Publishing .NET 8 backend..."
    local stage_dir
    stage_dir="$(mktemp -d)"
    if ! (
      cd "${REPO_ROOT}"
      dotnet publish server/Waters.Api/Waters.Api.csproj \
        --configuration Release \
        --output "${stage_dir}/publish" \
        /p:UseAppHost=false
    ) || [ ! -f "${stage_dir}/publish/Waters.Api.dll" ]; then
      log "ERROR: Backend publish failed."
      rm -rf "${stage_dir}"
      exec 9>&-
      return 1
    fi
    rsync -a --delete \
      --exclude='wwwroot' \
      --exclude='.env' \
      --exclude='waters.pid' \
      --exclude='waters.log' \
      --exclude='deploy.lock' \
      --exclude='.state' \
      "${stage_dir}/publish/" "${APP_DIR}/"
    rm -rf "${stage_dir}"
    server_hash="$(compute_hash "${REPO_ROOT}/server/Waters.Api")"
    echo "${server_hash}" > "${STATE_DIR}/server.hash"
    log "Backend updated in ${APP_DIR}"
  fi

  echo "${env_hash}" > "${STATE_DIR}/env.hash"

  if [ "${need_restart}" = "true" ] || ! is_running; then
    start_app
  fi
  exec 9>&-
}

cmd="${1:-start}"
case "${cmd}" in
  start)
    deploy_if_changed "true"
    ;;
  stop)
    stop_app
    log "Stopped."
    ;;
  status)
    printf '\n%-18s %-10s %-10s %-10s %-10s %s\n' "NAME" "STATUS" "PID" "MEM" "UPTIME" "INFO"
    printf '%s\n' "------------------------------------------------------------------------------"

    local_pid=""
    if command -v pm2 >/dev/null 2>&1; then
      local_pid="$(pm2 pid waters-server 2>/dev/null | head -n 1 | tr -d '[:space:]' || true)"
      if [ "${local_pid}" = "0" ]; then local_pid=""; fi
    fi
    if [ -z "${local_pid}" ] && is_running; then
      local_pid="$(cat "${PID_FILE}")"
    fi
    if [ -n "${local_pid}" ] && kill -0 "${local_pid}" 2>/dev/null; then
      local_mem="$(ps -o rss= -p "${local_pid}" 2>/dev/null | awk '{printf "%.1fMB", $1/1024}' || echo "-")"
      local_up="$(ps -o etime= -p "${local_pid}" 2>/dev/null | xargs || echo "-")"
      local_health="$(curl -fsS -m 2 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1 && echo "healthy :${PORT}" || echo "unhealthy :${PORT}")"
      printf '%-18s %-10s %-10s %-10s %-10s %s\n' "waters-server" "online" "${local_pid}" "${local_mem}" "${local_up}" "${local_health}"
    else
      printf '%-18s %-10s %-10s %-10s %-10s %s\n' "waters-server" "stopped" "-" "-" "-" "port :${PORT}"
    fi

    if [ -f "${APP_DIR}/wwwroot/index.html" ]; then
      local_files="$(find "${APP_DIR}/wwwroot" -type f 2>/dev/null | wc -l | xargs)"
      local_mtime="$(date -r "${APP_DIR}/wwwroot/index.html" '+%H:%M:%S' 2>/dev/null || echo "-")"
      printf '%-18s %-10s %-10s %-10s %-10s %s\n' "waters-client" "ready" "-" "-" "-" "${local_files} files (built ${local_mtime})"
    else
      printf '%-18s %-10s %-10s %-10s %-10s %s\n' "waters-client" "missing" "-" "-" "-" "${APP_DIR}/wwwroot"
    fi

    local_wpid="$(pgrep -f "user-deploy.sh watch" 2>/dev/null | head -n 1 || true)"
    if [ -n "${local_wpid}" ]; then
      local_wmem="$(ps -o rss= -p "${local_wpid}" 2>/dev/null | awk '{printf "%.1fMB", $1/1024}' || echo "-")"
      local_wup="$(ps -o etime= -p "${local_wpid}" 2>/dev/null | xargs || echo "-")"
      local_mode="$(command -v inotifywait >/dev/null 2>&1 && echo "inotify" || echo "poll ${POLL_INTERVAL}s")"
      printf '%-18s %-10s %-10s %-10s %-10s %s\n' "waters-watchdog" "online" "${local_wpid}" "${local_wmem}" "${local_wup}" "${local_mode}"
    else
      printf '%-18s %-10s %-10s %-10s %-10s %s\n' "waters-watchdog" "stopped" "-" "-" "-" "not running"
    fi
    printf '\n'
    ;;
  logs)
    touch "${LOG_FILE}"
    tail -n 50 -f "${LOG_FILE}"
    ;;
  watch)
    # Only build/deploy if files actually changed or app isn't deployed yet
    if [ ! -f "${APP_DIR}/Waters.Api.dll" ]; then
      deploy_if_changed "true"
    else
      deploy_if_changed "false"
      if ! is_running; then
        start_app
      fi
    fi
    if command -v inotifywait >/dev/null 2>&1; then
      while true; do
        inotifywait -qq -r \
          -e modify,create,delete,move \
          --exclude '(node_modules|dist|bin|obj|\.git|\.vite|tsbuildinfo|\.log$|\.tmp$|\.swp$)' \
          "${REPO_ROOT}/client" "${REPO_ROOT}/server/Waters.Api" "${REPO_ROOT}/.env" 2>/dev/null || sleep 2
        sleep "${DEBOUNCE_SECONDS}"
        deploy_if_changed "false" || log "Deploy failed; watcher staying alive."
      done
    else
      while true; do
        sleep "${POLL_INTERVAL}"
        deploy_if_changed "false" || log "Deploy failed; watcher staying alive."
      done
    fi
    ;;
  client-monitor)
    # Lightweight PM2 status entry for the built React SPA served from APP_DIR/wwwroot
    while true; do
      if [ ! -f "${APP_DIR}/wwwroot/index.html" ]; then
        log "ERROR: ${APP_DIR}/wwwroot/index.html missing"
        exit 1
      fi
      sleep 30
    done
    ;;
  *)
    echo "Usage: $0 {start|watch|client-monitor|stop|status|logs}"
    exit 1
    ;;
esac

#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# Waters Linux Server Build & Deployment Script (Ubuntu / Debian / RHEL)
# Builds React 19 SPA, publishes .NET 8 server + wwwroot to /opt/waters,
# and reloads systemd service cleanly.
# =============================================================================

APP_DIR="${APP_DIR:-/opt/waters}"
ENV_DIR="/etc/waters"
SERVICE_NAME="waters"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

echo "==> [1/5] Building React 19 SPA (Landing Page, Admin Console, Delivery Portal)..."
cd "${REPO_ROOT}/client"
npm ci --no-audit --no-fund
npm run build

echo "==> [2/5] Publishing ASP.NET Core 8 Release binary for Linux..."
cd "${REPO_ROOT}"
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "${STAGE_DIR}"' EXIT

dotnet publish server/Waters.Api/Waters.Api.csproj \
  --configuration Release \
  --output "${STAGE_DIR}/publish" \
  /p:UseAppHost=false

mkdir -p "${STAGE_DIR}/publish/wwwroot"
cp -a "${REPO_ROOT}/client/dist/." "${STAGE_DIR}/publish/wwwroot/"

echo "==> [3/5] Installing release artifacts to ${APP_DIR}..."
if ! id -u waters >/dev/null 2>&1; then
  sudo useradd --system --no-create-home --shell /usr/sbin/nologin waters
fi

sudo mkdir -p "${APP_DIR}" "${ENV_DIR}"
sudo rsync -a --delete "${STAGE_DIR}/publish/" "${APP_DIR}/"
sudo chown -R waters:waters "${APP_DIR}"

if [ ! -f "${ENV_DIR}/waters.env" ] && [ -f "${REPO_ROOT}/.env.example" ]; then
  sudo cp "${REPO_ROOT}/.env.example" "${ENV_DIR}/waters.env"
  sudo chmod 600 "${ENV_DIR}/waters.env"
  echo "    Created ${ENV_DIR}/waters.env from .env.example — update DATABASE_URL & secrets!"
fi

echo "==> [4/5] Configuring and restarting systemd unit (${SERVICE_NAME}.service)..."
sudo cp "${SCRIPT_DIR}/waters.service" "/etc/systemd/system/${SERVICE_NAME}.service"
sudo systemctl daemon-reload
sudo systemctl enable "${SERVICE_NAME}"
sudo systemctl restart "${SERVICE_NAME}"

echo "==> [5/5] Verifying server health..."
sleep 2
curl -fsS "http://127.0.0.1:${PORT:-4000}/api/health" && echo ""
echo "==> Deployment complete! Homepage live at / | Owner Console at /admin | Delivery at /delivery"

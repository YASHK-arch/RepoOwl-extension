#!/usr/bin/env bash
# Bootstraps self-hosted Activepieces (unlimited workflow executions) for Turing-agent.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_EXAMPLE="${SCRIPT_DIR}/.env.example"
ENV_FILE="${SCRIPT_DIR}/.env"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"

gen_hex() {
  local bytes="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  else
    python3 -c "import secrets; print(secrets.token_hex($bytes))"
  fi
}

if [ ! -f "$ENV_FILE" ]; then
  echo "[Activepieces] Creating .env from .env.example with generated secrets..."
  ENC_KEY="$(gen_hex 16)"
  JWT_SECRET="$(gen_hex 32)"
  API_KEY="$(gen_hex 24)"
  PG_PASS="$(gen_hex 16)"

  sed \
    -e "s/^AP_ENCRYPTION_KEY=$/AP_ENCRYPTION_KEY=${ENC_KEY}/" \
    -e "s/^AP_JWT_SECRET=$/AP_JWT_SECRET=${JWT_SECRET}/" \
    -e "s/^AP_API_KEY=$/AP_API_KEY=${API_KEY}/" \
    -e "s/^AP_POSTGRES_PASSWORD=$/AP_POSTGRES_PASSWORD=${PG_PASS}/" \
    "$ENV_EXAMPLE" > "$ENV_FILE"
  echo "[Activepieces] Created ${ENV_FILE} (gitignored)."
else
  echo "[Activepieces] Existing .env found — keeping current secrets."
fi

if [ "${1:-}" = "--skip-start" ]; then
  echo "[Activepieces] --skip-start specified; skipping docker compose up."
  exit 0
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: Docker is not installed or not in PATH." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Error: Docker daemon is not running." >&2
  exit 1
fi

echo "[Activepieces] Starting self-hosted Activepieces stack (unlimited executions)..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d

PORT="$(grep -E '^AP_PORT=' "$ENV_FILE" | head -n1 | cut -d= -f2- || echo 8080)"
URL="http://localhost:${PORT:-8080}"

echo "[Activepieces] Waiting for Activepieces UI at ${URL} ..."
for _ in $(seq 1 30); do
  if curl -sf "${URL}/api/v1/flags" >/dev/null 2>&1; then
    echo "[Activepieces] Ready at ${URL}"
    break
  fi
  sleep 2
done

cat <<EOF

Next steps:
  1. Open ${URL} and create your local admin account.
  2. Fill ACTIVEPIECES_EMAIL, ACTIVEPIECES_PASSWORD, and GITHUB_TOKEN in:
       ${ENV_FILE}
  3. Sync and publish all 4 Turing-agent flows:
       python3 ../scripts/sync_activepieces_flows.py
  4. Point GitHub / Jira webhooks to the printed /api/v1/webhooks/<flowId> URLs
     (expose via Cloudflare Tunnel, ngrok, or a VPS when receiving live webhooks).
EOF

#!/usr/bin/env bash
# Pulls and starts the just-published images, waits for both health
# checks, then prunes old images/build cache. Called by
# remote-apply-release.sh; not meant to be run standalone (though it's
# safe to re-run manually from ${DEPLOY_PATH} if .env.staging/.release.env
# are already in place -- useful for retrying a failed deploy without
# going through CI again).
set -euo pipefail

ROOT_DIR="${PWD}"
ENV_FILE="${ROOT_DIR}/.env.staging"
RELEASE_ENV_FILE="${ROOT_DIR}/.release.env"
COMPOSE_FILE="${ROOT_DIR}/docker-compose.staging.yml"

echo "[deploy] starting release apply in ${ROOT_DIR}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Missing ${ENV_FILE}. Refusing to deploy."
  exit 1
fi

if [[ ! -f "${COMPOSE_FILE}" ]]; then
  echo "Missing ${COMPOSE_FILE}. Refusing to deploy."
  exit 1
fi

if [[ ! -f "${RELEASE_ENV_FILE}" ]]; then
  echo "Missing ${RELEASE_ENV_FILE}. Refusing to deploy."
  exit 1
fi

set -a
source "${RELEASE_ENV_FILE}"
set +a

: "${AWS_REGION:=ap-southeast-1}"
: "${ECR_REGISTRY:?set in release env}"
: "${ECR_BACKEND_REPO:?set in release env}"
: "${ECR_FRONTEND_REPO:?set in release env}"
: "${IMAGE_TAG:?set in release env}"

echo "[deploy] validating compose configuration"
docker compose --env-file "${ENV_FILE}" --env-file "${RELEASE_ENV_FILE}" -f "${COMPOSE_FILE}" config >/dev/null

echo "[deploy] logging into ECR ${ECR_REGISTRY}"
if [[ -n "${ECR_PASSWORD:-}" ]]; then
  printf '%s' "${ECR_PASSWORD}" | docker login --username AWS --password-stdin "${ECR_REGISTRY}"
elif command -v aws >/dev/null 2>&1; then
  aws ecr get-login-password --region "${AWS_REGION}" | docker login --username AWS --password-stdin "${ECR_REGISTRY}"
else
  echo "ECR_PASSWORD was not provided and aws CLI is unavailable on the host."
  exit 1
fi

echo "[deploy] pulling backend/frontend images (db/cloudflared are stock images, pulled too if missing)"
docker compose --env-file "${ENV_FILE}" --env-file "${RELEASE_ENV_FILE}" -f "${COMPOSE_FILE}" pull backend frontend

echo "[deploy] starting containers (db, then backend/frontend once it's healthy, then cloudflared)"
docker compose --env-file "${ENV_FILE}" --env-file "${RELEASE_ENV_FILE}" -f "${COMPOSE_FILE}" up -d --remove-orphans

echo "[deploy] waiting for backend/frontend health checks"
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8010/api/health/ >/dev/null && curl -fsSI http://127.0.0.1:3100/ >/dev/null; then
    echo "Production deploy healthy."
    echo "[deploy] pruning unused images + build cache to reclaim disk"
    docker image prune -af >/dev/null 2>&1 || echo "[deploy] image prune skipped (non-fatal)"
    docker builder prune -af >/dev/null 2>&1 || echo "[deploy] builder prune skipped (non-fatal)"
    docker system df 2>/dev/null || true
    exit 0
  fi
  sleep 5
done

echo "Production health checks failed after deploy."
docker compose --env-file "${ENV_FILE}" --env-file "${RELEASE_ENV_FILE}" -f "${COMPOSE_FILE}" ps
docker compose --env-file "${ENV_FILE}" --env-file "${RELEASE_ENV_FILE}" -f "${COMPOSE_FILE}" logs --tail=100 db backend frontend cloudflared
exit 1

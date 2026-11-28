#!/usr/bin/env bash
# Run on the production instance by deploy-production.yml via SSM, never
# invoked directly. Rsyncs the extracted release into the live deploy path,
# downloads the pre-built .env.staging from the presigned URL GitHub Actions
# handed over (this script never constructs or sees individual secret
# values), writes .release.env with the non-secret image refs, then hands
# off to remote-deploy.sh.
set -euo pipefail

if [[ $# -ne 8 ]]; then
  echo "Usage: $0 <release-dir> <deploy-path> <aws-region> <ecr-registry> <backend-image> <frontend-image> <ecr-password-b64> <env-file-url>" >&2
  exit 1
fi

RELEASE_DIR="$1"
DEPLOY_PATH="$2"
AWS_REGION="$3"
ECR_REGISTRY="$4"
BACKEND_IMAGE="$5"
FRONTEND_IMAGE="$6"
ECR_PASSWORD_B64="$7"
ENV_FILE_URL="$8"

if [[ ! -d "${RELEASE_DIR}" ]]; then
  echo "Missing release directory: ${RELEASE_DIR}"
  exit 1
fi

mkdir -p "${DEPLOY_PATH}"

rsync -a --delete \
  --exclude '.env.staging' \
  --exclude '.release.env' \
  --exclude '.git/' \
  --exclude '.github/' \
  "${RELEASE_DIR}/" "${DEPLOY_PATH}/"

echo "[apply] fetching pre-built .env.staging"
curl -fsSL "${ENV_FILE_URL}" -o "${DEPLOY_PATH}/.env.staging"
chmod 600 "${DEPLOY_PATH}/.env.staging"

cat > "${DEPLOY_PATH}/.release.env" <<EOF
AWS_REGION=${AWS_REGION}
ECR_REGISTRY=${ECR_REGISTRY}
ECR_BACKEND_REPO=${BACKEND_IMAGE%:*}
ECR_FRONTEND_REPO=${FRONTEND_IMAGE%:*}
IMAGE_TAG=${BACKEND_IMAGE##*:}
EOF

cd "${DEPLOY_PATH}"
ECR_PASSWORD="$(printf '%s' "${ECR_PASSWORD_B64}" | base64 -d)"
export ECR_PASSWORD
bash ops/deploy/remote-deploy.sh

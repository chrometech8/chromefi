# CI and deploy

`.github/workflows/ci.yml` runs on every PR and on push to `main`. The `validate` job runs, in order: `ruff check .`, `manage.py check`, `manage.py test`, frontend `npm run lint`, `npm run test`, `npm run build`, a `docker compose -f docker-compose.staging.yml config` sanity check, and Docker builds of both images. A `security-audit` job runs alongside. Reproduce the relevant step locally before pushing; the commonest CI failure is ruff (import order `I001`, line length `E501` at 110).

Staging deploys from images pushed to ECR (`ap-southeast-1`), applied on the host by `ops/deploy/remote-deploy.sh` / `remote-apply-release.sh`. Secrets (DB password, Django secret key, SMTP, Xendit, Cloudflare tunnel, `FIRMWARE_CI_INGEST_TOKEN`) live in the GitHub environment, never in the repo. `FIRMWARE_CI_INGEST_TOKEN` must match the same-named secret in `chromefi-firmware`.

End-to-end tests are in `e2e/` (Playwright, `npm test` from that folder) and run against a live local stack.

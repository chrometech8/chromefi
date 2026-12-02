---
name: pre-push
description: Run the same checks ChromeFi Manager's GitHub CI runs (ruff, Django check and tests, frontend lint/test/build, staging compose config, dependency audits) locally, in CI order, before the user pushes. Use when asked to check a change is ready to push, after finishing a feature, or when CI failed and needs reproducing.
---

# Pre-push: reproduce CI locally

Mirrors `.github/workflows/ci.yml`. Run the steps in order and stop at the first failure to fix it, since later steps often fail for the same reason. If a step can't run here (no Docker, no Postgres), say so in the report instead of skipping silently.

## Backend (from `backend/`, using a working venv)

CI uses `ruff==0.17.4` from `requirements-dev.txt`. Use that version, since a different ruff can disagree.

```sh
ruff check .
```

If it fails, `ruff check --fix .` handles import order (`I001`). Wrap long lines (`E501`, 110 chars) by hand. Don't run `ruff format .` across the tree: CI doesn't check formatting, and the tree isn't fully formatted yet, so it would add noise to the diff.

```sh
python manage.py check
python manage.py test
```

Both need the `DJANGO_*` / `DATABASE_*` / `CORS_*` / `CSRF_*` / `CHROMEFI_MANAGER_FRONTEND_URL` env vars (CI sets them inline; locally `.env.development` provides them). `test` needs Postgres (`docker compose up -d db`). If Postgres isn't available, run the `verify-backend` skill for the changed endpoints instead and say that's what was done.

## Frontend (from `frontend/`)

```sh
npm ci            # only if package-lock.json changed or node_modules is missing
npm run lint
npm run test
VITE_API_BASE_URL=http://localhost:8010/api npm run build
```

## Repo root

```sh
cp .env.staging.example .env.staging
ECR_BACKEND_REPO=x/backend ECR_FRONTEND_REPO=x/frontend IMAGE_TAG=ci \
  docker compose -f docker-compose.staging.yml config > /dev/null
rm -f .env.staging
```

Only needed if a compose file or `.env.staging.example` changed. Remove `.env.staging` afterwards: it's gitignored, but it shouldn't be left behind with example values.

Docker image builds (`docker build ./backend`, `./frontend`) only need running if a Dockerfile, `requirements.txt`, or `package.json` changed.

## Security audit job (only when dependencies changed)

```sh
(cd backend && pip-audit -r requirements.txt)
(cd frontend && npm audit --audit-level=high)
```

## Report

List each step with pass/fail/skipped (and why skipped). Don't push: the user pushes.

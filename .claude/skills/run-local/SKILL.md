---
name: run-local
description: Start the ChromeFi Manager local stack (Postgres, Django backend, Vite frontend), make sure an admin account exists, and open the app to check a change in the real UI. Use when asked to run, start, or screenshot the app, or to see a frontend/backend change working end to end.
---

# Run ChromeFi Manager locally

Ports: frontend http://localhost:3100, API http://localhost:8010/api, Django admin http://localhost:8010/admin, Postgres on host port 5434.

## 1. Pick a mode, never both

Both modes bind 8010 and 3100. Check first:

```sh
docker compose ps
```

- **Docker (default, fewest moving parts):** `docker compose up -d` from the repo root. Source is bind-mounted, so edits hot-reload. Follow logs with `docker compose logs -f backend` / `frontend`.
- **Native (for debugging the backend):** `docker compose up -d db` only, then the backend and frontend below.

## 2. Native backend

From `backend/`. The local `.venv` may have been created under WSL. If `.venv/Scripts/python` doesn't exist or won't start on Windows, make a separate Windows venv rather than overwriting the WSL one:

```sh
python -m venv .venv-win
./.venv-win/Scripts/pip install -r requirements.txt -r requirements-dev.txt
./.venv-win/Scripts/python manage.py migrate
./.venv-win/Scripts/python manage.py runserver 8010
```

Run `runserver` in the background. `backend/.env.development` must exist (copy `.env.example`; its `DATABASE_PORT=5434` matches the compose db).

## 3. Native frontend

From `frontend/`: `npm install` once, then `npm run dev` in the background. `frontend/.env.development` must set `VITE_API_BASE_URL=http://localhost:8010/api`.

## 4. Admin account

There is no seeded admin. Create one non-interactively so the session doesn't block on a prompt:

```sh
# Docker mode: prefix with `docker compose exec backend`
DJANGO_SUPERUSER_PASSWORD='<pick a local-only password>' \
  python manage.py createsuperuser --noinput --email dev-admin@chromedia.com
```

If it already exists, reset its password with `python manage.py changepassword dev-admin@chromedia.com` or ask the user for the credentials they use. A local-only password is fine to show the user; never reuse a real one.

For a member view, sign up through `/signup` (always creates a `member`), or use the admin's "Login as user" on the Members page.

## 5. Smoke check, then drive it

```sh
curl -s http://localhost:8010/api/health/
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3100/
```

Then open http://localhost:3100, sign in, and go to the page the change touches. Look at it in a browser tool and take a screenshot; launching without interacting doesn't count as running it. Emails (signup, reset) print to the backend log in dev.

## 6. Clean up

Stop the background dev servers you started. `docker compose down` stops containers. Never add `-v` (that deletes the Postgres volume) unless the user asks.

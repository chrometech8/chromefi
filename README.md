# ChromeFi Manager

Licensing console for the ChromeFi PisoWifi fleet. Django 6 + DRF backend, Vite + React 19 + TypeScript frontend, standard email/password auth -- architecture mirrors Chromedia's internal Nexus tool; the auth/email system is ported from ChromeTAB's own working setup (`info@chrome-technology.com`).

## Pushing changes

Commit straight to `main`: no feature branches, no pull requests. GitHub never merges a pushed branch by itself, so work pushed anywhere else doesn't reach `main`, and CI (`ci.yml`) only checks it as a branch.

Once per clone (WSL), so `git pull` rebases instead of stopping with "divergent branches":

```sh
git config pull.rebase true
```

Every push:

```sh
git status -sb   # first line must read: ## main...origin/main
git pull
git push
```

Signs it went to the wrong place: `git push` prints `* [new branch]`, or GitHub shows a yellow "had recent pushes ... Compare & pull request" banner. To move a side branch (here `feat/x`) onto `main`:

```sh
git checkout main
git pull
git merge --ff-only feat/x      # refused? main moved: see below
git push
git branch -d feat/x
git push origin --delete feat/x  # only if the branch was pushed
```

If `--ff-only` refuses, put the branch on top of `main` first, then repeat the merge: `git checkout feat/x && git rebase main && git checkout main`.

## Local dev

Two ways to run the backend/frontend locally -- pick one, don't run both at once (they'd fight over ports 8010/3100).

### Option A: native (faster iteration, easier debugging)

Requires Docker Desktop (for the local Postgres container only), Python 3.12+, Node 22+.

```
# 1. Bring up local Postgres
docker compose up -d db

# 2. Backend
cd backend
python -m venv .venv
./.venv/Scripts/pip install -r requirements.txt   # Windows
# ./.venv/bin/pip install -r requirements.txt     # macOS/Linux/WSL
cp .env.example .env.development   # already present in this repo with working dev defaults
python manage.py migrate
python manage.py createsuperuser --email you@chromedia.com   # role is always admin; prompts for a real password
python manage.py runserver 8010

# 3. Frontend
cd ../frontend
npm install
npm run dev
```

### Option B: everything in Docker (no local Python/Node needed, closer to staging)

```
docker compose up -d
docker compose exec backend python manage.py createsuperuser --email you@chromedia.com
```

Both `backend` and `frontend` bind-mount the source and run the dev server (`runserver`/`vite dev`) inside the container, so edits on the host still hot-reload. `docker compose logs -f backend` / `frontend` to follow output; `docker compose down` to stop (add `-v` to also drop the Postgres volume).

Either way: Frontend: http://localhost:3100 · Backend API: http://localhost:8010/api · Django admin: http://localhost:8010/admin

## Auth

Standard email + password, no Google/SSO:

- **Sign up** (`/signup`) -- anyone, any email domain, always created as the lowest role (`member`). Sends a welcome email and alerts every admin.
- **Sign in** (`/`) -- "Remember this device" sets a 30-day session; unchecked, the session ends when the browser closes.
- **Forgot/Reset password** (`/forgot-password`, `/reset-password?uid=&token=`) -- Django's own `PasswordResetTokenGenerator`, so a token is automatically invalid the moment the password actually changes.
- **Members (admin invite)** -- `POST /api/members/` or `python manage.py grant_role --email someone@chromedia.com --role admin` creates/promotes an account directly; a newly created one gets a "set your password" email (same reset-link mechanism as forgot-password, since there's no password to hand them). This path still enforces `@chromedia.com` -- public self-signup does not.

In local dev, `EMAIL_BACKEND` defaults to the console backend (`.env.development`), so every email just prints to the `backend` service's own logs (`docker compose logs -f backend`) instead of sending real mail -- no SMTP credentials needed to test signup/reset flows. Switch it to `django.core.mail.backends.smtp.EmailBackend` and fill in `EMAIL_HOST_PASSWORD` (the real `info@chrome-technology.com` mailbox password) to test real delivery; see `.env.example` for the full SMTP block. Every send (success or failure) is also logged to the `SentEmail` model, visible in Django admin.

## Licensing API

- `GET/POST /api/licenses/` -- admin-only, list/issue licenses
- `PATCH/DELETE /api/licenses/<id>/` -- admin-only, change status / remove
- `POST /api/licenses/validate/` -- called by a router itself (`{license_key, device_id}`), no session required. Point the OpenWrt box's own periodic check-in at this endpoint.

## Docker / staging

`docker-compose.yml` is local dev tooling only (throwaway Postgres). `docker-compose.staging.yml` runs the real `backend`/`frontend` images (built via each service's own `Dockerfile`) against a staging Postgres, matching Nexus's deploy shape -- see that file's own comments.

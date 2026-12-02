---
name: verify-backend
description: Verify a ChromeFi Manager backend change by calling the real endpoints through Django's test client in a throwaway SQLite harness, with no Postgres or running server needed. Use after changing a view, serializer, service, permission, or session behavior in backend/, before reporting the change done.
---

# Verify a backend change with a scratch harness

Exercises the real URLconf, views, permissions, and sessions against an in-memory SQLite database. It's for checking behavior, not a substitute for adding a real test under `backend/<app>/tests.py` when the logic deserves one.

## 1. Scratch venv (outside the repo)

Use the session scratchpad, never the repo. Match the pinned versions in `backend/requirements.txt`:

```sh
SCRATCH="<scratchpad>/verify-backend"
python -m venv "$SCRATCH/venv"
"$SCRATCH/venv/Scripts/pip" install -q -r backend/requirements.txt   # bin/ on Linux/WSL
```

Reuse the venv across checks in the same session; only reinstall if `requirements.txt` changed.

## 2. Harness script

Write `$SCRATCH/check.py`. The order matters: env vars, then `sys.path`, then the SQLite override, then `django.setup()`.

```python
import os, sys, json

os.environ.update({
    "DJANGO_SECRET_KEY": "verify", "DJANGO_DEBUG": "0",
    "DJANGO_ALLOWED_HOSTS": "testserver,localhost",
    "DATABASE_HOST": "x", "DATABASE_PORT": "5432", "DATABASE_NAME": "x",
    "DATABASE_USER": "x", "DATABASE_PASSWORD": "x",
    "CORS_ALLOWED_ORIGINS": "http://localhost:3100",
    "CSRF_TRUSTED_ORIGINS": "http://localhost:3100",
    "CHROMEFI_MANAGER_FRONTEND_URL": "http://localhost:3100",
    "DJANGO_SETTINGS_MODULE": "config.settings",
})
sys.path.insert(0, r"<repo>/backend")

from django.conf import settings
import django
settings.DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
django.setup()

from django.test.utils import setup_test_environment
from django.test.runner import DiscoverRunner
setup_test_environment()
runner = DiscoverRunner(verbosity=0)
old = runner.setup_databases()

from django.test import Client
from accounts.models import User, Role   # adjust to the models you need

admin = User.objects.create_user(email="admin@chromedia.com", password="x", role=Role.ADMIN)
member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)

c = Client()
c.force_login(admin)
r = c.get("/api/members/")
print(r.status_code, json.dumps(r.json(), indent=1)[:500])

failures = []
def check(label, cond):
    print(("PASS " if cond else "FAIL ") + label)
    if not cond:
        failures.append(label)

check("admin can list members", r.status_code == 200)
# ... one check per behavior the change is supposed to have, including the
# permission-denied and invalid-input cases, not just the happy path.

runner.teardown_databases(old)
sys.exit(1 if failures else 0)
```

`create_user(email, password=None, role=Role.MEMBER, **extra_fields)` is the signature in `accounts/models.py`; re-check it if that file changed.

## 3. Run it isolated

```sh
cd "$SCRATCH" && ./venv/Scripts/python -I check.py
```

`-I` keeps the scratch folder off the import path. Every route is under `/api/...`; a 404 usually means the prefix is missing.

## What to cover

- Happy path, with the response body and the database side effects (re-query the rows).
- Permission boundaries: anonymous (401/403), member hitting an admin endpoint (403).
- Bad input (400 with a `detail` or field errors).
- Activity log rows written by the change (`activity_log.models.ActivityEntry`).
- Session-dependent flows (login, impersonation): use one `Client`, and remember `login()` flushes the session when switching users.

## Finish

Report which checks ran and their PASS/FAIL lines. Then run `ruff check .` in `backend/`. Delete `$SCRATCH` when the session's checks are done.

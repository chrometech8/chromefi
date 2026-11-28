#!/bin/sh
# Runs at container start, not build time, since Django settings needs the
# real env vars (DATABASE_*, DJANGO_SECRET_KEY, etc.) to import successfully
# -- those only exist at runtime via the deploy's .env file, not during
# `docker build`.
set -e

# A docker-compose `command:` override replaces everything below -- without
# this, the ENTRYPOINT-wrapped image ignores `command:` entirely and always
# runs gunicorn regardless of what a future service asks for.
if [ "$#" -gt 0 ]; then
  exec "$@"
fi

python manage.py migrate --noinput
python manage.py collectstatic --noinput

exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 3 --timeout 60

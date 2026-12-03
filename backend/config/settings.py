import os
from pathlib import Path

import environ
from django.core.exceptions import ImproperlyConfigured  # noqa: F401 -- env.str/env.int raise this themselves

BASE_DIR = Path(__file__).resolve().parent.parent

# DJANGO_ENV only chooses which env file to load, so it must come from the
# process environment before any file is read.
DJANGO_ENV = os.environ.get("DJANGO_ENV", "development")
environ.Env.read_env(BASE_DIR / f".env.{DJANGO_ENV}")

env = environ.Env()

SECRET_KEY = env.str("DJANGO_SECRET_KEY")
DEBUG = env.bool("DJANGO_DEBUG")
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS")

# nginx terminates TLS and proxies to this backend over plain HTTP
# (frontend/nginx.conf's own `proxy_pass http://backend:8000/...`),
# forwarding X-Forwarded-Proto so Django can tell the two apart -- but
# without this setting, Django never trusts that header, so
# request.is_secure() (and therefore request.build_absolute_uri(), used
# by downloads.serializers.build_file_url) always sees a plain HTTP
# connection and builds http:// URLs even on an https:// site. Harmless
# until something actually calls build_absolute_uri() -- which nothing
# did until the firmware-download proxy endpoint was added, at which
# point every download link silently became http:// and stopped working.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# Discrete fields rather than one DATABASE_URL string -- a password needing a
# character like @ or / never has to be URL-encoded, and rotating it touches
# one line instead of reconstructing the whole string.
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": env.str("DATABASE_HOST"),
        "PORT": env.int("DATABASE_PORT"),
        "NAME": env.str("DATABASE_NAME"),
        "USER": env.str("DATABASE_USER"),
        "PASSWORD": env.str("DATABASE_PASSWORD"),
    }
}

CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS")
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS")

# Base URL of the frontend -- used to build links inside emails (password
# reset, set-password invite). No default: a reset link built against the
# wrong origin silently sends people to a page that can't exist.
CHROMEFI_MANAGER_FRONTEND_URL = env.str("CHROMEFI_MANAGER_FRONTEND_URL")

# SMTP mailer -- same account/provider as ChromeTAB's own working mailer
# (accounts.mailer), Namecheap Private Email at info@chrome-technology.com.
# Real defaults (not "") for host/user, matching backend/.env.example and
# the comment in .env.staging.example promising these already default
# correctly -- only EMAIL_HOST_PASSWORD has no sane default (it's the one
# actual secret), everything else here is the same for every environment.
EMAIL_BACKEND = env.str("EMAIL_BACKEND", default="django.core.mail.backends.smtp.EmailBackend")
EMAIL_HOST = env.str("EMAIL_HOST", default="mail.privateemail.com")
EMAIL_PORT = env.int("EMAIL_PORT", default=587)
EMAIL_HOST_USER = env.str("EMAIL_HOST_USER", default="info@chrome-technology.com")
EMAIL_HOST_PASSWORD = env.str("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=True)
EMAIL_USE_SSL = env.bool("EMAIL_USE_SSL", default=False)
EMAIL_TIMEOUT = env.int("EMAIL_TIMEOUT", default=15)
EMAIL_FAIL_SILENTLY = env.bool("EMAIL_FAIL_SILENTLY", default=False)
DEFAULT_FROM_EMAIL = env.str("DEFAULT_FROM_EMAIL", default="info@chrome-technology.com")

# Xendit (license purchases, Purchase License page) -- same account/
# provider ChromeTAB's own portal already uses in production
# (portal/backend/config/settings.py), same two env var names so the
# existing Xendit dashboard webhook configuration and secret key can be
# reused as-is rather than provisioning a second Xendit account.
# XENDIT_SECRET_KEY has no default (no sane one exists); the Purchase
# License checkout endpoint refuses outright until it's set
# (payments.xendit.xendit_enabled).
XENDIT_API_BASE_URL = env.str("XENDIT_API_BASE_URL", default="https://api.xendit.co")
XENDIT_SECRET_KEY = env.str("XENDIT_SECRET_KEY", default="")
XENDIT_CALLBACK_TOKEN = env.str("XENDIT_CALLBACK_TOKEN", default="")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "corsheaders",
    "accounts",
    "licenses",
    "downloads",
    "activity_log",
    "alerts",
    "payments",
    "tv",
]

AUTH_USER_MODEL = "accounts.User"

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "accounts.middleware.EnforceActiveUserMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# With no LOGGING override, Django's own default routes an unhandled 500
# (django.request, ERROR level) to mail_admins ONLY when DEBUG=False --
# never to the console -- and gunicorn has no --access-logfile/--error-logfile
# set either (see docker-entrypoint.sh), so a real exception could happen
# with nothing in `docker logs` to show it. This sends every Django-level
# warning/error (including every unhandled 500) straight to stdout instead,
# which `docker logs` always captures -- no mail backend or admin-email
# configuration needed. (Same incident class Nexus hit live, 2026-11-24.)
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": "INFO",
    },
    "loggers": {
        "django.request": {
            "handlers": ["console"],
            "level": "ERROR",
            "propagate": False,
        },
    },
}

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["accounts.authentication.SessionAuthentication"],
    "EXCEPTION_HANDLER": "accounts.exceptions.exception_handler",
    # Not a global DEFAULT_THROTTLE_CLASSES -- only LicenseActivateView opts
    # in (it takes a password, unlike every other AllowAny view here), via
    # its own throttle_classes. A blanket default would need every scope
    # pre-registered below or DRF raises ImproperlyConfigured on views (like
    # LicenseValidateView) that don't set throttle_classes themselves.
    "DEFAULT_THROTTLE_RATES": {
        "license-activate": "10/hour",
        "device-trial-seen": "20/hour",
    },
}

CORS_ALLOW_CREDENTIALS = True
SESSION_COOKIE_AGE = 60 * 60 * 12
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_HTTPONLY = False
CSRF_COOKIE_SECURE = not DEBUG
# Unset (the default) makes this cookie host-only, which is right for local dev
# (frontend and backend are both "localhost", just different ports -- cookies
# aren't port-scoped). Only needs widening to a shared parent domain once the
# frontend and backend live on different *subdomains* in staging/production --
# see CSRF_COOKIE_DOMAIN's own use in Nexus for the exact same reasoning.
CSRF_COOKIE_DOMAIN = env.str("CSRF_COOKIE_DOMAIN", default=None)

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# File uploads (firmware images today; any future attachment should also
# go through a FileField on this same STORAGES config, never a hand-rolled
# path under BASE_DIR) -- "local" writes to MEDIA_ROOT on this container's
# own disk (fine for dev, and simplest for a single-box deploy that isn't
# ready for S3 yet); "s3" is what production actually uses, so no file
# ever has to live on the app server itself there. Switching is one env
# var; no code in downloads/ (or anywhere else) needs to know which one is
# active.
STORAGE_BACKEND = env.str("STORAGE_BACKEND", default="local")

# Shared secret the firmware-build CI pipeline (chrometech8/chromefi-firmware,
# a separate repo) sends to upload a newly built router/ESP32 firmware image
# without a human re-uploading it by hand -- see downloads.permissions.
# Blank by default (not required for local dev); production sets a real
# value via GitHub secrets on BOTH repos (see deploy-production's workflow).
FIRMWARE_CI_INGEST_TOKEN = env.str("FIRMWARE_CI_INGEST_TOKEN", default="")

# Django's own defaults (2.5MB for both) reject a firmware upload long
# before downloads.models.MAX_FIRMWARE_SIZE_BYTES (200MB) ever gets a
# chance to -- matches nginx.conf's client_max_body_size, with the same
# bit of headroom over the 200MB hard limit for multipart overhead.
DATA_UPLOAD_MAX_MEMORY_SIZE = 210 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 210 * 1024 * 1024

if STORAGE_BACKEND == "s3":
    STORAGES = {
        "default": {
            "BACKEND": "storages.backends.s3.S3Storage",
            "OPTIONS": {
                "bucket_name": env.str("AWS_STORAGE_BUCKET_NAME"),
                "region_name": env.str("AWS_S3_REGION_NAME"),
                # Blank (the default) lets boto3 fall back to the
                # container/instance's own IAM role instead of a long-lived
                # static key pair -- set these explicitly only where that
                # role-based auth isn't available.
                "access_key": env.str("AWS_ACCESS_KEY_ID", default=""),
                "secret_key": env.str("AWS_SECRET_ACCESS_KEY", default=""),
                "default_acl": None,
                # Pre-signed, time-limited URLs rather than relying on the
                # bucket/object being public -- firmware images are only
                # meant to be reachable by a signed-in ChromeFi Manager
                # account (see downloads.views), not the open internet.
                "querystring_auth": True,
                "querystring_expire": 3600,
            },
        },
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }
    # Unused when STORAGES["default"] is S3 -- file.url is already absolute.
    MEDIA_URL = env.str("MEDIA_URL", default="")
else:
    STORAGES = {
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }
    MEDIA_URL = "/media/"
    MEDIA_ROOT = BASE_DIR / "media"

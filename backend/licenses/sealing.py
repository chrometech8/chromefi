"""Encryption at rest for the router admin passwords kept on License
(router_admin_password), so a database dump or backup alone doesn't give
away every machine's admin page.

The key is derived from DJANGO_SECRET_KEY, so there is no second secret to
deploy. Changing DJANGO_SECRET_KEY makes the stored copies unreadable:
unseal() returns None for them, and each router's next password change
stores a fresh one.
"""

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings

_PURPOSE = b"chromefi-manager/router-admin-password/v1:"


def _fernet() -> Fernet:
    digest = hashlib.sha256(_PURPOSE + settings.SECRET_KEY.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def seal(plaintext: str) -> str:
    return _fernet().encrypt(plaintext.encode()).decode()


def unseal(token: str) -> str | None:
    """The plaintext, or None if there's nothing stored or it can't be read
    (sealed under a different secret key)."""
    if not token:
        return None
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        return None

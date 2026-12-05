"""Encryption at rest for the secrets kept on License (router_admin_password,
coinslot_shared_secret), so a database dump or backup alone doesn't give
away every machine's admin page or coinslot pairing.

The key is derived from DJANGO_SECRET_KEY, so there is no second secret to
deploy. Changing DJANGO_SECRET_KEY makes the stored copies unreadable:
unseal() returns None for them. Each router's next password change stores
a fresh password; the coinslot secret is sent again on the next heartbeat
(the reply's shared_secret_on_record tells the router to).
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

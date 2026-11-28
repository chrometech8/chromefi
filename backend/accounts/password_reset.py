from django.conf import settings
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from accounts.models import User

# Django's own token generator: encodes the user's password hash + last_login
# + a timestamp into the token, so it auto-invalidates the moment the
# password actually changes (no separate token table to manage or expire).
TOKEN_GENERATOR = PasswordResetTokenGenerator()


def build_reset_url(user: User) -> str:
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = TOKEN_GENERATOR.make_token(user)
    base = settings.CHROMEFI_MANAGER_FRONTEND_URL.rstrip("/")
    return f"{base}/reset-password?uid={uid}&token={token}"


def resolve_user_from_reset_link(*, uid: str, token: str) -> User | None:
    try:
        user_id = force_str(urlsafe_base64_decode(uid))
        user = User.objects.get(pk=user_id)
    except (User.DoesNotExist, ValueError, TypeError, OverflowError):
        return None
    if not TOKEN_GENERATOR.check_token(user, token):
        return None
    return user

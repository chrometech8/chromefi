from django.contrib.auth.hashers import make_password

from accounts.models import Role, User

# The only domain the admin-facing "add a member" UI accepts -- this
# account's own people, not a general invite system. The `grant_role`
# management command (bootstrap/scripting) deliberately does NOT enforce
# this: an operator typing a command already knows what they're doing, and
# the very first admin account has to come from somewhere before any UI
# exists to add one.
ALLOWED_EMAIL_DOMAIN = "chromedia.com"


class InvalidEmailDomain(Exception):
    def __init__(self, email: str):
        self.email = email
        super().__init__(email)


class LastAdminError(Exception):
    pass


class LastActiveAdminError(Exception):
    pass


class EmailAlreadyRegistered(Exception):
    pass


def signup_user(*, email: str, name: str, password: str) -> User:
    """Public self-signup -- any email domain, always the lowest role
    (Role.MEMBER). Mirrors ChromeTAB's own signup(): "Public signup is
    always a client account; never inherit elevated flags." An admin
    promotes an account afterwards via Members, same as any other role
    change."""
    normalized = User.objects.normalize_email(email).lower()
    if User.objects.filter(email=normalized).exists():
        raise EmailAlreadyRegistered(email)
    return User.objects.create_user(email=normalized, password=password, role=Role.MEMBER, name=name)


def grant_role(
    *, email: str, role: str, name: str | None = None, enforce_domain: bool = False
) -> tuple[User, bool]:
    """Creates or updates an account and sets its role -- the one place
    this logic lives, shared by the `grant_role` management command and
    the admin-only Member management UI (accounts.views.
    MemberListCreateView), so onboarding through the UI is exactly the
    same operation the CLI always did, not a second path that could drift
    from it."""
    normalized = User.objects.normalize_email(email).lower()
    if enforce_domain and not normalized.endswith(f"@{ALLOWED_EMAIL_DOMAIN}"):
        raise InvalidEmailDomain(email)

    user, created = User.objects.get_or_create(
        email=normalized, defaults={"role": role, "password": make_password(None)}
    )
    user.role = role
    user.is_staff = role == Role.ADMIN
    if name:
        user.name = name
    user.save()
    return user, created


def set_member_role(*, target: User, role: str) -> User:
    """Promotes/demotes an existing account -- refuses to demote the last
    remaining admin, which would lock every admin-only feature (including
    this one) behind a role nobody left can grant back without falling
    through to the CLI."""
    if (
        target.role == Role.ADMIN
        and role == Role.MEMBER
        and not User.objects.filter(role=Role.ADMIN).exclude(pk=target.pk).exists()
    ):
        raise LastAdminError

    target.role = role
    target.is_staff = role == Role.ADMIN
    target.save()
    return target


def set_member_active(*, target: User, is_active: bool) -> User:
    """Blocks/unblocks an account -- the admin-facing equivalent of GitLab's
    own Users > Block action. A blocked account keeps its role and license
    history untouched; it just can't sign in (accounts.views.LoginView's
    authenticate() call already refuses an inactive user) and
    accounts.middleware.EnforceActiveUserMiddleware ends its session on its
    very next request if it was already signed in. Refuses to block the
    last remaining active admin, same reasoning as set_member_role's
    last-admin guard: it would lock every admin-only feature (including
    this one) with nobody left able to unblock it back without falling
    through to the CLI."""
    if (
        target.role == Role.ADMIN
        and not is_active
        and not User.objects.filter(role=Role.ADMIN, is_active=True).exclude(pk=target.pk).exists()
    ):
        raise LastActiveAdminError

    target.is_active = is_active
    target.save()
    return target

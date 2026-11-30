from django.contrib.auth import authenticate, login, logout
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.mailer import (
    send_admin_new_signup_alert_email,
    send_password_reset_email,
    send_set_password_invite_email,
    send_signup_welcome_email,
)
from accounts.models import Role, User
from accounts.password_reset import build_reset_url, resolve_user_from_reset_link
from accounts.permissions import IsAdmin
from accounts.serializers import (
    LoginSerializer,
    MemberDistributorUpdateSerializer,
    MemberRoleUpdateSerializer,
    MemberStatusUpdateSerializer,
    MemberWriteSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    SignupSerializer,
    serialize_member,
)
from accounts.services import (
    EmailAlreadyRegistered,
    InvalidEmailDomain,
    LastActiveAdminError,
    LastAdminError,
    grant_role,
    set_member_active,
    set_member_role,
    signup_user,
)
from activity_log.models import ActivityVerb
from activity_log.services import log_activity
from licenses.models import TRIAL_DURATION, DeviceTrialRecord, License, LicenseStatus

# Session key stashing the real admin's user id while that admin's session
# is "being" a member (see MemberImpersonateView/StopImpersonationView).
# django.contrib.auth.login() cycles the session key (new cookie value, to
# block session-fixation) but keeps the session's own stored data across
# that cycle, so this survives both the start and the eventual return.
IMPERSONATOR_SESSION_KEY = "impersonator_id"

# A long-lived session when "remember this device" is checked at login;
# otherwise the session cookie expires when the browser closes (Django's
# set_expiry(0)).
REMEMBERED_SESSION_AGE_SECONDS = 60 * 60 * 24 * 30


def serialize_user(user: User) -> dict:
    return {"email": user.email, "name": user.name, "role": user.role, "isDistributor": user.is_distributor}


class SessionView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        get_token(request)
        if request.user.is_authenticated:
            impersonator_id = request.session.get(IMPERSONATOR_SESSION_KEY)
            impersonator = User.objects.filter(pk=impersonator_id).first() if impersonator_id else None
            return Response(
                {
                    "status": "authenticated",
                    "user": serialize_user(request.user),
                    "impersonatedBy": impersonator.email if impersonator else None,
                }
            )
        return Response({"status": "anonymous"})


# DRF only enforces CSRF for already-authenticated sessions, so without this
# an anonymous login/signup POST is open to login CSRF.
@method_decorator(csrf_protect, name="dispatch")
class SignupView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        body = SignupSerializer(data=request.data)
        body.is_valid(raise_exception=True)

        try:
            user = signup_user(
                email=body.validated_data["email"],
                name=body.validated_data["name"],
                password=body.validated_data["password"],
            )
        except EmailAlreadyRegistered:
            return Response({"detail": "This email is already registered."}, status=status.HTTP_409_CONFLICT)

        send_signup_welcome_email(recipient_email=user.email, full_name=user.name)
        for admin in User.objects.filter(role="admin", is_active=True).exclude(email=""):
            send_admin_new_signup_alert_email(
                recipient_email=admin.email,
                admin_name=admin.name,
                new_user_full_name=user.name,
                new_user_email=user.email,
            )

        login(request, user)
        return Response(
            {"status": "authenticated", "user": serialize_user(user)}, status=status.HTTP_201_CREATED
        )


@method_decorator(csrf_protect, name="dispatch")
class LoginView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        body = LoginSerializer(data=request.data)
        body.is_valid(raise_exception=True)

        user = authenticate(
            request, username=body.validated_data["email"], password=body.validated_data["password"]
        )
        if not user:
            return Response({"code": "invalid_credential"}, status=status.HTTP_401_UNAUTHORIZED)

        login(request, user)
        if body.validated_data["remember_device"]:
            request.session.set_expiry(REMEMBERED_SESSION_AGE_SECONDS)
        else:
            request.session.set_expiry(0)  # expires when the browser closes
        # A fresh, explicit sign-in always starts as that account itself --
        # clears any stale impersonation stash left over from a session that
        # logged in again without going through "Return to admin" first.
        request.session.pop(IMPERSONATOR_SESSION_KEY, None)

        return Response({"status": "authenticated", "user": serialize_user(user)})


class LogoutView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


@method_decorator(csrf_protect, name="dispatch")
class PasswordResetRequestView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        body = PasswordResetRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        email = body.validated_data["email"].strip().lower()

        user = User.objects.filter(email=email).first()
        if user:
            send_password_reset_email(
                recipient_email=user.email, full_name=user.name, reset_url=build_reset_url(user)
            )
        # Same generic response regardless of whether the account exists,
        # so this endpoint can't be used to enumerate registered emails.
        return Response({"message": "If the email is registered, a reset link will be sent."})


@method_decorator(csrf_protect, name="dispatch")
class PasswordResetConfirmView(APIView):
    permission_classes = (AllowAny,)

    def post(self, request):
        body = PasswordResetConfirmSerializer(data=request.data)
        body.is_valid(raise_exception=True)

        user = resolve_user_from_reset_link(
            uid=body.validated_data["uid"], token=body.validated_data["token"]
        )
        if user is None:
            return Response({"detail": "Invalid or expired reset link."}, status=status.HTTP_400_BAD_REQUEST)

        user.set_password(body.validated_data["new_password"])
        user.save(update_fields=["password"])
        return Response({"message": "Password has been reset successfully."})


class MemberListCreateView(APIView):
    """Admin-only onboarding -- the UI equivalent of the `grant_role`
    management command, backed by the exact same `accounts.services.
    grant_role` function so neither path can drift from the other. A newly
    created account gets a set-password invite email (same reset-link
    mechanism as "forgot password" -- there's no password to hand them)."""

    permission_classes = (IsAdmin,)

    def get(self, request):
        return Response([serialize_member(u) for u in User.objects.all().order_by("email")])

    def post(self, request):
        body = MemberWriteSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            user, created = grant_role(
                email=body.validated_data["email"],
                role=body.validated_data["role"],
                name=body.validated_data.get("name") or None,
                enforce_domain=True,
            )
        except InvalidEmailDomain:
            return Response(
                {"detail": "Email must be an @chromedia.com address."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if created:
            send_set_password_invite_email(
                recipient_email=user.email, full_name=user.name, reset_url=build_reset_url(user)
            )
            log_activity(actor=request.user, verb=ActivityVerb.MEMBER_INVITED, target_label=user.email)
        else:
            log_activity(
                actor=request.user,
                verb=ActivityVerb.MEMBER_ROLE_CHANGED,
                target_label=user.email,
                detail=f"Role set to {user.role}",
            )
        return Response(
            serialize_member(user), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK
        )


class UserSearchView(APIView):
    """Backs the account-picker in any License Transfer form. Admins (full
    directory access via Members already) get fuzzy, paginated search: type
    part of an email, pick from up to 10 matches, page for more. A member
    transferring their own license gets exact-match-only, capped to a
    single result and never paginated -- "search for a specific email
    address", not browse-the-whole-directory, so self-service transfer
    can't be used to enumerate every registered account."""

    permission_classes = (IsAuthenticated,)
    PAGE_SIZE = 10

    def get(self, request):
        query = request.query_params.get("q", "").strip()
        is_admin = request.user.role == Role.ADMIN

        users = User.objects.all().order_by("email")
        if not is_admin:
            if not query:
                return Response({"results": [], "hasMore": False})
            return Response(
                {
                    "results": [
                        {"id": u.id, "email": u.email, "name": u.name}
                        for u in users.filter(email__iexact=query)[:1]
                    ],
                    "hasMore": False,
                }
            )

        try:
            page = max(1, int(request.query_params.get("page", "1")))
        except ValueError:
            page = 1
        if query:
            users = users.filter(email__icontains=query)

        offset = (page - 1) * self.PAGE_SIZE
        page_plus_one = list(users[offset : offset + self.PAGE_SIZE + 1])
        has_more = len(page_plus_one) > self.PAGE_SIZE
        results = page_plus_one[: self.PAGE_SIZE]

        return Response(
            {
                "results": [
                    {"id": u.id, "email": u.email, "name": u.name} for u in results
                ],
                "hasMore": has_more,
            }
        )


class MemberDetailView(APIView):
    permission_classes = (IsAdmin,)

    def patch(self, request, pk):
        try:
            target = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        body = MemberRoleUpdateSerializer(data=request.data)
        body.is_valid(raise_exception=True)

        try:
            set_member_role(target=target, role=body.validated_data["role"])
        except LastAdminError:
            return Response(
                {"detail": "Can't demote the last remaining admin."},
                status=status.HTTP_409_CONFLICT,
            )

        log_activity(
            actor=request.user,
            verb=ActivityVerb.MEMBER_ROLE_CHANGED,
            target_label=target.email,
            detail=f"Role set to {target.role}",
        )
        return Response(serialize_member(target))


class MemberStatusView(APIView):
    """Blocks/unblocks a member account -- the admin-facing equivalent of
    GitLab's own Users > Block action, kept as its own endpoint (like
    licenses' separate transfer/revoke actions) rather than folded into
    MemberDetailView's role PATCH, since it's a distinct action with its
    own guard (can't block the last active admin)."""

    permission_classes = (IsAdmin,)

    def patch(self, request, pk):
        try:
            target = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        body = MemberStatusUpdateSerializer(data=request.data)
        body.is_valid(raise_exception=True)

        try:
            set_member_active(target=target, is_active=body.validated_data["is_active"])
        except LastActiveAdminError:
            return Response(
                {"detail": "Can't block the last remaining active admin."},
                status=status.HTTP_409_CONFLICT,
            )

        log_activity(
            actor=request.user,
            verb=ActivityVerb.MEMBER_BLOCKED if not target.is_active else ActivityVerb.MEMBER_UNBLOCKED,
            target_label=target.email,
        )
        return Response(serialize_member(target))


class MemberDistributorView(APIView):
    """Manually grants/revokes distributor pricing status. The same
    is_distributor field is normally flipped on automatically the first
    time someone buys a Distributor-tier license (payments.services), but
    an admin may need to grant it directly (e.g. a reseller arrangement
    made outside a purchase) or revoke it. Its own endpoint, same as
    MemberStatusView's block/unblock, since it's an independent axis from
    role."""

    permission_classes = (IsAdmin,)

    def patch(self, request, pk):
        try:
            target = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        body = MemberDistributorUpdateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        is_distributor = body.validated_data["is_distributor"]

        if target.is_distributor != is_distributor:
            target.is_distributor = is_distributor
            target.save(update_fields=["is_distributor"])
            log_activity(
                actor=request.user,
                verb=ActivityVerb.MEMBER_DISTRIBUTOR_CHANGED,
                target_label=target.email,
                detail="Promoted to distributor" if is_distributor else "Distributor status revoked",
            )
        return Response(serialize_member(target))


class MemberLicenseStatsView(APIView):
    """Backs the Members page's per-row expandable stats. License counts
    come straight from this member's own License rows. DeviceTrialRecord
    (the on-device 3-day trial before a license is activated) has no user
    link at all -- a device is anonymous until it actually activates a
    license under some account -- so "trial machines" here is necessarily
    limited to devices that already activated one of THIS member's
    licenses, split by whether their original trial window (matched by
    MAC) has since lapsed. A device still anonymously mid-trial, with no
    license yet, can't be attributed to anyone and isn't counted here."""

    permission_classes = (IsAdmin,)

    def get(self, request, pk):
        try:
            target = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        licenses = License.objects.filter(owner=target)
        device_ids = [lic.device_id for lic in licenses if lic.device_id]
        now = timezone.now()
        trial_activated = 0
        trial_expired = 0
        for record in DeviceTrialRecord.objects.filter(device_mac__in=device_ids):
            if now >= record.trial_started_at + TRIAL_DURATION:
                trial_expired += 1
            else:
                trial_activated += 1

        return Response(
            {
                "licenseAvailable": licenses.filter(device_id="").count(),
                "licenseUsed": licenses.exclude(device_id="").count(),
                "totalMachinesActive": licenses.filter(status=LicenseStatus.ACTIVE)
                .exclude(device_id="")
                .count(),
                "trialMachinesActivated": trial_activated,
                "trialMachinesExpired": trial_expired,
            }
        )


class MemberImpersonateView(APIView):
    """Admin-only "Login as user": swaps this admin's own session to be
    signed in as the target member, after stashing the admin's own id so
    StopImpersonatingView can switch back later. Restricted to an active,
    non-admin target -- this is for looking at a member's account the way
    they see it (support/debugging), not an admin-to-admin tool, and a
    blocked account's session would just be ended on its very next request
    anyway (accounts.middleware.EnforceActiveUserMiddleware)."""

    permission_classes = (IsAdmin,)

    def post(self, request, pk):
        if request.session.get(IMPERSONATOR_SESSION_KEY):
            return Response(
                {"detail": "Return to your own account before impersonating someone else."},
                status=status.HTTP_409_CONFLICT,
            )
        try:
            target = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        if target.pk == request.user.pk:
            return Response(
                {"detail": "You're already signed in as yourself."}, status=status.HTTP_400_BAD_REQUEST
            )
        if target.role == Role.ADMIN:
            return Response(
                {"detail": "Can't impersonate another admin."}, status=status.HTTP_400_BAD_REQUEST
            )
        if not target.is_active:
            return Response(
                {"detail": "Can't log in as a blocked account."}, status=status.HTTP_400_BAD_REQUEST
            )

        admin = request.user
        login(request, target)
        # Must be set AFTER login(), not before: switching the session from
        # one already-authenticated user to a *different* one makes
        # django.contrib.auth.login() flush the whole session (not just
        # cycle its key, which is all it does from an anonymous session) to
        # avoid leaking the old user's session data to the new one -- a key
        # stashed beforehand would just be wiped out along with it.
        request.session[IMPERSONATOR_SESSION_KEY] = admin.pk
        log_activity(actor=admin, verb=ActivityVerb.MEMBER_IMPERSONATION_STARTED, target_label=target.email)
        return Response({"status": "authenticated", "user": serialize_user(target)})


class StopImpersonatingView(APIView):
    """"Return to admin" -- only meaningful while IMPERSONATOR_SESSION_KEY
    is actually set, so this is gated on being signed in at all
    (IsAuthenticated), not IsAdmin: the whole point is that request.user is
    currently the impersonated member, who would fail an IsAdmin check."""

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        admin_id = request.session.get(IMPERSONATOR_SESSION_KEY)
        if not admin_id:
            return Response(
                {"detail": "Not currently impersonating anyone."}, status=status.HTTP_400_BAD_REQUEST
            )

        try:
            admin = User.objects.get(pk=admin_id, role=Role.ADMIN)
        except User.DoesNotExist:
            request.session.pop(IMPERSONATOR_SESSION_KEY, None)
            return Response(
                {"detail": "Original admin account no longer exists."}, status=status.HTTP_400_BAD_REQUEST
            )

        # No need to pop IMPERSONATOR_SESSION_KEY first -- login() below
        # flushes the whole session anyway, switching from the member's
        # session to the admin's (see MemberImpersonateView's own comment
        # on why that happens).
        impersonated_label = request.user.email
        login(request, admin)
        log_activity(
            actor=admin, verb=ActivityVerb.MEMBER_IMPERSONATION_ENDED, target_label=impersonated_label
        )
        return Response({"status": "authenticated", "user": serialize_user(admin)})

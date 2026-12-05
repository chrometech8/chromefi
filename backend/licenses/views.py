import datetime

from django.db.models import Q
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from accounts.models import Role, User
from accounts.permissions import IsAdmin
from activity_log.models import ActivityVerb
from activity_log.services import log_activity
from licenses.models import (
    DeviceTrialRecord,
    License,
    LicenseOffer,
    LicenseStatus,
    LicenseTransferLog,
    LicenseTransferOffer,
)
from licenses.serializers import (
    DeviceTrialSeenSerializer,
    HeartbeatSerializer,
    LicenseActivateSerializer,
    LicenseBulkTransferSerializer,
    LicenseGenerateSerializer,
    LicenseOfferWriteSerializer,
    LicenseStatusUpdateSerializer,
    LicenseTransferSerializer,
    LicenseValidateSerializer,
    MachineAliasSerializer,
    serialize_license,
    serialize_offer,
    serialize_transfer_log,
    serialize_transfer_offer,
    serialize_trial_record,
)
from licenses.services import (
    DeviceAlreadyLicensed,
    InvalidCredentials,
    LicenseNotActivatable,
    LicenseNotFound,
    LicenseNotTransferable,
    NotYourOffer,
    OfferNotPending,
    RemoteUpdateUnavailable,
    SameOwnerTransfer,
    TransferAlreadyPending,
    UpdateAlreadySent,
    accept_transfer_offer,
    activate_license,
    bulk_transfer_licenses,
    cancel_firmware_update,
    create_transfer_offer,
    decline_transfer_offer,
    generate_licenses,
    is_license_usable,
    latest_router_firmware_version,
    record_device_trial_seen,
    record_heartbeat,
    release_license_device,
    request_firmware_update,
    reveal_coinslot_shared_secret,
    reveal_router_admin_password,
    set_license_status,
    set_machine_alias,
    validate_license,
)


def _not_transferable_response(exc: LicenseNotTransferable) -> Response:
    return Response(
        {
            "detail": f"This license is {exc.status} and can't be transferred. "
            "Set it back to active first."
        },
        status=status.HTTP_409_CONFLICT,
    )


def _owns_or_admin(request, license_obj: License) -> bool:
    return request.user.role == Role.ADMIN or license_obj.owner_id == request.user.id


class LicenseActivateThrottle(AnonRateThrottle):
    # Keyed by source IP like every AnonRateThrottle -- this endpoint takes a
    # password, so it needs its own (tighter) scope rather than sharing
    # whatever default anon rate the rest of the API might one day set.
    scope = "license-activate"


class DeviceTrialSeenThrottle(AnonRateThrottle):
    # A router calls this at most a few times a day (once when it stamps a
    # new local trial, then every 6h via license-check.sh until synced) --
    # its own scope keeps a flood of fabricated device_id values from one
    # source from being able to bloat DeviceTrialRecord.
    scope = "device-trial-seen"


class LicenseListCreateView(APIView):
    permission_classes = (IsAdmin,)

    def get(self, request):
        licenses = License.objects.select_related("owner").all()
        query = request.query_params.get("q", "").strip()
        if query:
            licenses = licenses.filter(
                Q(license_key__icontains=query)
                | Q(device_id__icontains=query)
                | Q(owner__email__icontains=query)
            )
        latest = latest_router_firmware_version()
        return Response([serialize_license(lic, latest_firmware=latest) for lic in licenses])

    def post(self, request):
        body = LicenseGenerateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        created = generate_licenses(count=body.validated_data["count"])
        log_activity(
            actor=request.user,
            verb=ActivityVerb.LICENSE_GENERATED,
            target_label=f"{len(created)} license key(s)",
            detail="\n".join(lic.license_key for lic in created),
        )
        return Response(
            [serialize_license(lic) for lic in created], status=status.HTTP_201_CREATED
        )


class AdminActiveMachinesView(APIView):
    """Admin-only, system-wide (unlike MyLicensesView's "mine" scope) --
    every PisoWifi router currently holding an active license, regardless
    of who owns it. Backs the Machines > Active page."""

    permission_classes = (IsAdmin,)

    def get(self, request):
        licenses = (
            License.objects.select_related("owner")
            .filter(status=LicenseStatus.ACTIVE)
            .exclude(device_id="")
        )
        latest = latest_router_firmware_version()
        return Response([serialize_license(lic, latest_firmware=latest) for lic in licenses])


class AdminTrialMachinesView(APIView):
    """Admin-only, system-wide record of every router that's ever reported
    a local trial start (see licenses.models.DeviceTrialRecord) -- when it
    started, when it's due to end (or already has), and whether that same
    MAC has since activated a real license. Backs the Machines > Trial
    page."""

    permission_classes = (IsAdmin,)

    def get(self, request):
        records = DeviceTrialRecord.objects.order_by("-trial_started_at")
        licenses_by_mac = {
            lic.device_id: lic
            for lic in License.objects.filter(device_id__in=[r.device_mac for r in records])
        }
        latest = latest_router_firmware_version()
        return Response(
            [
                serialize_trial_record(
                    record, linked_license=licenses_by_mac.get(record.device_mac), latest_firmware=latest
                )
                for record in records
            ]
        )


class MyLicensesView(APIView):
    """Backs the member-facing Licensing/Machines pages -- any signed-in
    account (not just admins) can see the licenses actually assigned to
    them, read-only. No generate/transfer/delete here; those stay
    admin-only on LicenseListCreateView/LicenseTransferView/LicenseDetailView."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        licenses = License.objects.filter(owner=request.user)
        query = request.query_params.get("q", "").strip()
        if query:
            licenses = licenses.filter(
                Q(license_key__icontains=query) | Q(device_id__icontains=query)
            )
        latest = latest_router_firmware_version()
        return Response([serialize_license(lic, latest_firmware=latest) for lic in licenses])


class LicenseDetailView(APIView):
    permission_classes = (IsAdmin,)

    def patch(self, request, pk):
        try:
            license_obj = License.objects.get(pk=pk)
        except License.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        body = LicenseStatusUpdateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        old_status = license_obj.status
        new_status = body.validated_data["status"]
        set_license_status(license_obj=license_obj, status=new_status)
        if new_status != old_status:
            log_activity(
                actor=request.user,
                verb=ActivityVerb.LICENSE_STATUS_CHANGED,
                target_label=license_obj.license_key,
                detail=f"{old_status} -> {new_status}",
            )
        return Response(serialize_license(license_obj))

    def delete(self, request, pk):
        # A real SQL DELETE (not a status flag) -- the row and its
        # transfer_logs (CASCADE) are gone for good, so a device still
        # holding this key will 404 ("not_found") on its next validate/
        # activate call, same as any other key that never existed.
        deleted_count, _ = License.objects.filter(pk=pk).delete()
        if not deleted_count:
            return Response(status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)


class LicenseTransferView(APIView):
    """Admins can transfer any license. An owner can also transfer their
    own (self-service, from the Machines/Licensing page) -- same endpoint,
    same UserSearchView-backed email picker, just gated to "yours or
    you're an admin" instead of admin-only. Doesn't move ownership on the
    spot -- creates a pending LicenseTransferOffer the recipient has to
    accept (see MyTransferOffersView / AcceptTransferOfferView) before
    anything actually changes."""

    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        try:
            license_obj = License.objects.get(pk=pk)
        except License.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        if not _owns_or_admin(request, license_obj):
            return Response(status=status.HTTP_404_NOT_FOUND)

        body = LicenseTransferSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            to_user = User.objects.get(pk=body.validated_data["owner_id"])
        except User.DoesNotExist:
            return Response({"detail": "No such user."}, status=status.HTTP_404_NOT_FOUND)

        try:
            offer = create_transfer_offer(
                license_obj=license_obj,
                to_user=to_user,
                created_by=request.user,
                note=body.validated_data.get("note", ""),
            )
        except LicenseNotTransferable as exc:
            return _not_transferable_response(exc)
        except SameOwnerTransfer:
            return Response(
                {"detail": "That account already owns this license."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except TransferAlreadyPending:
            return Response(
                {"detail": "A transfer is already pending for this license."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(serialize_transfer_offer(offer), status=status.HTTP_201_CREATED)


class LicenseBulkTransferView(APIView):
    """Admin-only bulk variant of LicenseTransferView: reassigns many
    licenses to one target user in one call. Unlike the single-license
    Transfer button, this moves ownership immediately rather than creating
    a LicenseTransferOffer per license -- requiring the recipient to accept
    dozens of individual offers would defeat the point of doing this in
    bulk. A license that can't be transferred (wrong status, already
    belongs to the target, or a stale id) is skipped rather than failing
    the whole request; the response lists what actually happened to each
    one so the admin can see and retry just those."""

    permission_classes = (IsAdmin,)

    def post(self, request):
        body = LicenseBulkTransferSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            to_user = User.objects.get(pk=body.validated_data["owner_id"])
        except User.DoesNotExist:
            return Response({"detail": "No such user."}, status=status.HTTP_404_NOT_FOUND)

        succeeded, failures = bulk_transfer_licenses(
            license_ids=body.validated_data["license_ids"],
            to_user=to_user,
            performed_by=request.user,
            note=body.validated_data.get("note", ""),
        )
        if succeeded:
            log_activity(
                actor=request.user,
                verb=ActivityVerb.LICENSE_TRANSFERRED,
                target_label=f"{len(succeeded)} license(s) -> {to_user.email}",
                detail="\n".join(
                    f"{lic.license_key}: {from_label} -> {to_user.email}"
                    for lic, from_label in succeeded
                ),
            )
        return Response(
            {
                "transferred": [serialize_license(lic) for lic, _ in succeeded],
                "failed": failures,
            }
        )


class MyTransferOffersView(APIView):
    """Backs the member-facing "License Offers" page: every transfer offer
    ever sent to this account, newest first, so Accept/Decline has
    something to act on and past decisions stay visible."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        offers = LicenseTransferOffer.objects.select_related("license", "from_owner").filter(
            to_user=request.user
        )
        return Response([serialize_transfer_offer(o) for o in offers])


class AcceptTransferOfferView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        try:
            offer = LicenseTransferOffer.objects.get(pk=pk)
        except LicenseTransferOffer.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        try:
            accept_transfer_offer(offer=offer, accepting_user=request.user)
        except NotYourOffer:
            return Response(status=status.HTTP_404_NOT_FOUND)
        except OfferNotPending:
            return Response(
                {"detail": "This offer has already been responded to."},
                status=status.HTTP_409_CONFLICT,
            )
        except LicenseNotTransferable as exc:
            return _not_transferable_response(exc)
        from_label = offer.from_owner.email if offer.from_owner else "Unassigned"
        log_activity(
            actor=request.user,
            verb=ActivityVerb.LICENSE_TRANSFERRED,
            target_label=offer.license.license_key,
            detail=f"{from_label} -> {offer.to_user.email}",
        )
        return Response(serialize_transfer_offer(offer))


class DeclineTransferOfferView(APIView):
    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        try:
            offer = LicenseTransferOffer.objects.get(pk=pk)
        except LicenseTransferOffer.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        try:
            decline_transfer_offer(offer=offer, declining_user=request.user)
        except NotYourOffer:
            return Response(status=status.HTTP_404_NOT_FOUND)
        except OfferNotPending:
            return Response(
                {"detail": "This offer has already been responded to."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(serialize_transfer_offer(offer))


class LicenseRevokeDeviceView(APIView):
    """Self-service "Revoke" on the owner's own Machines page (admins can
    also call it): unbinds the device currently holding this license,
    without touching owner or status -- see
    licenses.services.release_license_device for what that means for the
    machine that loses it."""

    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        try:
            license_obj = License.objects.get(pk=pk)
        except License.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        if not _owns_or_admin(request, license_obj):
            return Response(status=status.HTTP_404_NOT_FOUND)

        old_device_id = license_obj.device_id
        release_license_device(license_obj=license_obj)
        if old_device_id:
            log_activity(
                actor=request.user,
                verb=ActivityVerb.LICENSE_DEVICE_RELEASED,
                target_label=license_obj.license_key,
                detail=f"Device {old_device_id} released",
            )
        return Response(serialize_license(license_obj))


class LicenseAliasView(APIView):
    """Rename a machine from the Machines page (owner, or any admin). The
    router takes the new alias from its next heartbeat reply."""

    permission_classes = (IsAuthenticated,)

    def patch(self, request, pk):
        license_obj = License.objects.select_related("owner").filter(pk=pk).first()
        if license_obj is None or not _owns_or_admin(request, license_obj):
            return Response(status=status.HTTP_404_NOT_FOUND)
        body = MachineAliasSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        old_alias = license_obj.alias
        license_obj = set_machine_alias(license_obj=license_obj, alias=body.validated_data["alias"])
        if license_obj.alias != old_alias:
            log_activity(
                actor=request.user,
                verb=ActivityVerb.MACHINE_RENAMED,
                target_label=license_obj.license_key,
                detail=f'"{old_alias}" -> "{license_obj.alias}"',
            )
        return Response(serialize_license(license_obj))


class LicenseRouterPasswordView(APIView):
    """The eye button on a machine's details (owner, or any admin): POST
    returns the router admin password on record. A POST, not a GET, so it
    is only ever read on purpose and never cached; each read is logged."""

    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        license_obj = License.objects.select_related("owner").filter(pk=pk).first()
        if license_obj is None or not _owns_or_admin(request, license_obj):
            return Response(status=status.HTTP_404_NOT_FOUND)
        password = reveal_router_admin_password(license_obj)
        if password is not None:
            log_activity(
                actor=request.user,
                verb=ActivityVerb.ROUTER_PASSWORD_VIEWED,
                target_label=license_obj.license_key,
                detail=license_obj.alias or license_obj.device_id,
            )
        response = Response({"password": password})
        response["Cache-Control"] = "no-store"
        return response


class LicenseCoinslotSecretView(APIView):
    """The eye button for the ESP32 coinslot's shared secret on a machine's
    details (owner, or any admin), the same as LicenseRouterPasswordView:
    a POST, never cached, each read logged."""

    permission_classes = (IsAuthenticated,)

    def post(self, request, pk):
        license_obj = License.objects.select_related("owner").filter(pk=pk).first()
        if license_obj is None or not _owns_or_admin(request, license_obj):
            return Response(status=status.HTTP_404_NOT_FOUND)
        secret = reveal_coinslot_shared_secret(license_obj)
        if secret is not None:
            log_activity(
                actor=request.user,
                verb=ActivityVerb.COINSLOT_SECRET_VIEWED,
                target_label=license_obj.license_key,
                detail=license_obj.alias or license_obj.device_id,
            )
        response = Response({"secret": secret})
        response["Cache-Control"] = "no-store"
        return response


class LicenseFirmwareUpdateView(APIView):
    """"Update now" on the Machines pages (owner, or any admin): POST
    queues an update to the latest published router firmware, which the
    router picks up on its next heartbeat; DELETE withdraws it while the
    router hasn't picked it up yet. See licenses.services.
    request_firmware_update."""

    permission_classes = (IsAuthenticated,)

    def _license(self, request, pk) -> License | None:
        license_obj = License.objects.select_related("owner").filter(pk=pk).first()
        if license_obj is None or not _owns_or_admin(request, license_obj):
            return None
        return license_obj

    def post(self, request, pk):
        license_obj = self._license(request, pk)
        if license_obj is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        try:
            license_obj, newly_requested = request_firmware_update(license_obj=license_obj)
        except RemoteUpdateUnavailable as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        if newly_requested:
            log_activity(
                actor=request.user,
                verb=ActivityVerb.FIRMWARE_UPDATE_REQUESTED,
                target_label=license_obj.license_key,
                detail=f"Update of {license_obj.device_id} to v{license_obj.update_target_version}",
            )
        return Response(serialize_license(license_obj))

    def delete(self, request, pk):
        license_obj = self._license(request, pk)
        if license_obj is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        try:
            license_obj = cancel_firmware_update(license_obj=license_obj)
        except UpdateAlreadySent:
            return Response(
                {"detail": "The router has already started updating."}, status=status.HTTP_409_CONFLICT
            )
        return Response(serialize_license(license_obj))


class LicenseTransferLogListView(APIView):
    """Admins see every completed transfer (fleet-wide audit trail). A
    member sees only the ones involving their own account, either side --
    and only the ones another member actually initiated (self-service,
    member-to-member). Admin-initiated transfers (e.g. ChromeFi Manager
    staff handing a freshly-generated key to a customer for the first
    time) are excluded from a member's own view -- that's routine
    provisioning, not something between members."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        logs = LicenseTransferLog.objects.select_related(
            "license", "from_owner", "to_owner", "initiated_by"
        ).all()
        if request.user.role != Role.ADMIN:
            logs = logs.filter(Q(from_owner=request.user) | Q(to_owner=request.user))
            logs = logs.exclude(initiated_by__role=Role.ADMIN)
        license_id = request.query_params.get("license_id")
        if license_id:
            logs = logs.filter(license_id=license_id)
        return Response([serialize_transfer_log(log) for log in logs])


class LicenseOfferListCreateView(APIView):
    permission_classes = (IsAdmin,)

    def get(self, request):
        return Response([serialize_offer(o) for o in LicenseOffer.objects.all()])

    def post(self, request):
        body = LicenseOfferWriteSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        offer = LicenseOffer.objects.create(**body.validated_data)
        return Response(serialize_offer(offer), status=status.HTTP_201_CREATED)


class LicenseOfferDetailView(APIView):
    permission_classes = (IsAdmin,)

    def patch(self, request, pk):
        try:
            offer = LicenseOffer.objects.get(pk=pk)
        except LicenseOffer.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        body = LicenseOfferWriteSerializer(data=request.data, partial=True)
        body.is_valid(raise_exception=True)
        for field, value in body.validated_data.items():
            setattr(offer, field, value)
        offer.save()
        return Response(serialize_offer(offer))

    def delete(self, request, pk):
        LicenseOffer.objects.filter(pk=pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class LicenseValidateView(APIView):
    """Called by the router itself (not a signed-in admin) on boot and
    periodically after, to confirm its license is still good. Authenticated
    by the license_key + device_id pair it was issued, not a session --
    there is no browser and no cookie jar on an OpenWrt box."""

    permission_classes = (AllowAny,)

    def post(self, request):
        body = LicenseValidateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            license_obj = validate_license(**body.validated_data)
        except LicenseNotFound:
            return Response(
                {"valid": False, "reason": "not_found"}, status=status.HTTP_404_NOT_FOUND
            )
        return Response(
            {
                "valid": is_license_usable(license_obj),
                "status": license_obj.status,
                "expiresAt": license_obj.expires_at.isoformat() if license_obj.expires_at else None,
            }
        )


class HeartbeatView(APIView):
    """Called by the router itself every 2 minutes (firmware's
    heartbeat.sh): reports its status and gets back any pending command --
    today only "update to version X", which the router carries out with
    its own update path. Authenticated by the license_key + device_id pair,
    like LicenseValidateView."""

    permission_classes = (AllowAny,)

    def post(self, request):
        body = HeartbeatSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            reply = record_heartbeat(**body.validated_data)
        except LicenseNotFound:
            return Response({"reason": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        if reply.renamed_from is not None:
            log_activity(
                actor=None,  # the router itself
                verb=ActivityVerb.MACHINE_RENAMED,
                target_label=body.validated_data["license_key"],
                detail=f'"{reply.renamed_from}" -> "{reply.alias}" (on the router)',
            )
        if reply.admin_password_changed:
            log_activity(
                actor=None,  # the router itself
                verb=ActivityVerb.ROUTER_PASSWORD_SAVED,
                target_label=body.validated_data["license_key"],
                detail="Changed on the router",
            )
        if reply.shared_secret_changed:
            log_activity(
                actor=None,  # the router itself
                verb=ActivityVerb.COINSLOT_SECRET_SAVED,
                target_label=body.validated_data["license_key"],
                detail="Reported by the router",
            )
        return Response(
            {
                "update": {"version": reply.update_to} if reply.update_to else None,
                "alias": reply.alias,
                "admin_password_saved": reply.admin_password_saved,
                "shared_secret_saved": reply.shared_secret_saved,
                "shared_secret_on_record": reply.shared_secret_on_record,
            }
        )


class DeviceTrialSeenView(APIView):
    """Public (no auth), called by the router itself, best-effort: once
    the moment it's about to stamp a local trial (license.sh's
    license_init_trial), and periodically after via license-check.sh
    until it gets back a confirmed response. See licenses.services.
    record_device_trial_seen for why this exists -- it's the one thing
    that survives a factory-reset-style reflash wiping the router's own
    local trial stamp, since device_id here is read from hardware and a
    software reflash can't change it."""

    permission_classes = (AllowAny,)
    throttle_classes = (DeviceTrialSeenThrottle,)

    def post(self, request):
        body = DeviceTrialSeenSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        started_at = datetime.datetime.fromtimestamp(
            body.validated_data["started_at"], tz=datetime.UTC
        )
        authoritative = record_device_trial_seen(
            device_mac=body.validated_data["device_id"],
            started_at=started_at,
            firmware_version=body.validated_data["firmware_version"],
        )
        return Response({"started_at": int(authoritative.timestamp())})


class LicenseActivateView(APIView):
    """Called from the PisoWifi device's own System > License Activation
    form once its local trial has ended -- the one request that turns a
    trial/expired License into ACTIVE. Requires the operator's own ChromeFi
    Manager account credentials in the body (there's no session/cookie on
    an OpenWrt box), on top of the license_key + device_id pair validate/
    already checks."""

    permission_classes = (AllowAny,)
    throttle_classes = (LicenseActivateThrottle,)

    def post(self, request):
        body = LicenseActivateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            license_obj = activate_license(**body.validated_data)
        except InvalidCredentials:
            return Response(
                {"valid": False, "reason": "invalid_credentials"},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        except LicenseNotFound:
            return Response(
                {"valid": False, "reason": "not_found"}, status=status.HTTP_404_NOT_FOUND
            )
        except LicenseNotActivatable as exc:
            return Response(
                {"valid": False, "reason": exc.status}, status=status.HTTP_403_FORBIDDEN
            )
        except DeviceAlreadyLicensed:
            return Response(
                {"valid": False, "reason": "device_already_licensed"},
                status=status.HTTP_409_CONFLICT,
            )
        log_activity(
            actor=None,  # the router itself, not a signed-in admin session
            verb=ActivityVerb.LICENSE_ACTIVATED,
            target_label=license_obj.license_key,
            detail=f"Activated by {body.validated_data['email']}",
        )
        return Response(
            {
                "valid": True,
                "status": license_obj.status,
                "expiresAt": license_obj.expires_at.isoformat() if license_obj.expires_at else None,
                "alias": license_obj.alias,
            }
        )

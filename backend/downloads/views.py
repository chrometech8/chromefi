from django.core.exceptions import ValidationError
from django.http import FileResponse
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import STOCK_FIRMWARE_ROLES
from accounts.permissions import IsAdmin, IsAdminOrTechnician
from activity_log.models import ActivityVerb
from activity_log.services import log_activity
from downloads.models import RESTRICTED_DEVICE_MODELS, FirmwareImage
from downloads.permissions import HasFirmwareIngestToken
from downloads.serializers import (
    FirmwareImagePatchSerializer,
    FirmwareImageUploadSerializer,
    StockFirmwareRequestSerializer,
    build_file_url,
    serialize_firmware_image,
)
from downloads.services import (
    StockFirmwareRefused,
    StockFirmwareUnavailable,
    authorize_stock_firmware,
    delete_firmware_image,
    release_license_for_stock,
    set_firmware_image_fields,
    upload_firmware_image,
)


def _has_stock_access(user) -> bool:
    return user.is_authenticated and user.role in STOCK_FIRMWARE_ROLES


def _file_response(image: FirmwareImage) -> FileResponse:
    filename = image.original_filename or image.file.name.rsplit("/", 1)[-1]
    return FileResponse(image.file.open("rb"), as_attachment=True, filename=filename)


class FirmwareImageListCreateView(APIView):
    """Admin: the "Images" page for one device model -- every uploaded
    build (active or retired), and the upload form itself."""

    permission_classes = (IsAdmin,)
    parser_classes = (MultiPartParser, FormParser)

    def get(self, request):
        images = FirmwareImage.objects.select_related("uploaded_by").all()
        device_model = request.query_params.get("device_model")
        if device_model:
            images = images.filter(device_model=device_model)
        return Response([serialize_firmware_image(img, request) for img in images])

    def post(self, request):
        body = FirmwareImageUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            image = upload_firmware_image(
                device_model=body.validated_data["device_model"],
                file=body.validated_data["file"],
                version=body.validated_data.get("version", ""),
                notes=body.validated_data.get("notes", ""),
                uploaded_by=request.user,
            )
        except ValidationError as exc:
            return Response({"detail": "; ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        log_activity(
            actor=request.user,
            verb=ActivityVerb.FIRMWARE_PUBLISHED,
            target_label=f"{image.get_device_model_display()} v{image.version}",
        )
        return Response(serialize_firmware_image(image, request), status=status.HTTP_201_CREATED)


class FirmwareImageDetailView(APIView):
    permission_classes = (IsAdmin,)

    def patch(self, request, pk):
        try:
            image = FirmwareImage.objects.get(pk=pk)
        except FirmwareImage.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)

        body = FirmwareImagePatchSerializer(data=request.data, partial=True)
        body.is_valid(raise_exception=True)
        set_firmware_image_fields(image=image, **body.validated_data)
        return Response(serialize_firmware_image(image, request))

    def delete(self, request, pk):
        try:
            image = FirmwareImage.objects.get(pk=pk)
        except FirmwareImage.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        delete_firmware_image(image=image)
        return Response(status=status.HTTP_204_NO_CONTENT)


class FirmwareImageFileView(APIView):
    """Streams the actual firmware bytes through this app's own domain
    instead of ever handing out a direct storage URL -- see
    downloads.serializers.build_file_url for why (in short: a pre-signed
    S3 URL embeds this AWS account's bucket name/account ID and an
    access-key ID in its querystring, which has no business leaking to
    whoever downloads a firmware image or inspects a router's own
    OTA-update traffic). AllowAny, same effective trust level as before:
    a pre-signed URL carried no Django auth either, just a time-limited
    signature anyone holding the link could already use regardless of
    session."""

    permission_classes = (AllowAny,)

    def get(self, request, pk):
        try:
            image = FirmwareImage.objects.get(pk=pk)
        except FirmwareImage.DoesNotExist:
            return Response(status=status.HTTP_404_NOT_FOUND)
        # The stock image is the one exception to "same trust as a
        # pre-signed link": only admins and technicians get it. 404, not
        # 403, so a guessed pk says nothing about what's there.
        if image.device_model in RESTRICTED_DEVICE_MODELS and not _has_stock_access(request.user):
            return Response(status=status.HTTP_404_NOT_FOUND)
        return _file_response(image)


class FirmwareIngestView(APIView):
    """Used only by the firmware-build CI pipeline (a separate repo), never
    by the frontend -- see downloads.permissions.HasFirmwareIngestToken.
    No session/cookie involved at all, so authentication is disabled
    outright rather than left to fall through SessionAuthentication's CSRF
    check (which only applies when a session is actually present, but
    there's nothing for it to check here regardless)."""

    authentication_classes = ()
    permission_classes = (HasFirmwareIngestToken,)
    parser_classes = (MultiPartParser, FormParser)

    def post(self, request):
        body = FirmwareImageUploadSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:
            image = upload_firmware_image(
                device_model=body.validated_data["device_model"],
                file=body.validated_data["file"],
                version=body.validated_data.get("version", ""),
                notes=body.validated_data.get("notes", ""),
                uploaded_by=None,
            )
        except ValidationError as exc:
            return Response({"detail": "; ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
        log_activity(
            actor=None,  # CI pipeline, not a signed-in admin session
            verb=ActivityVerb.FIRMWARE_PUBLISHED,
            target_label=f"{image.get_device_model_display()} v{image.version}",
            detail="Published by chromefi-firmware CI",
        )
        return Response(serialize_firmware_image(image, request), status=status.HTTP_201_CREATED)


class LatestFirmwareImageView(APIView):
    """Public, unauthenticated -- called by the router itself (OpenWrt
    cgi-bin, see rootfs/www/cgi-bin/check-firmware-update and
    apply-firmware-update), which has no ChromeFi Manager login/session of
    its own. Deliberately minimal: just enough for an OTA check (version +
    a direct download URL), not the full admin-oriented metadata. The
    firmware binary itself isn't sensitive -- it's the same file any
    signed-in member can already download -- so AllowAny here doesn't
    expose anything a login would otherwise protect."""

    permission_classes = (AllowAny,)

    def get(self, request):
        device_model = request.query_params.get("device_model")
        if not device_model:
            return Response({"detail": "device_model is required."}, status=status.HTTP_400_BAD_REQUEST)

        image = (
            FirmwareImage.objects.filter(device_model=device_model, is_active=True)
            .order_by("-uploaded_at")
            .first()
        )
        if image is None or device_model in RESTRICTED_DEVICE_MODELS:
            return Response(
                {"detail": "No published firmware for this device model."}, status=status.HTTP_404_NOT_FOUND
            )

        return Response({"version": image.version, "url": build_file_url(request, image)})


class AvailableFirmwareImagesView(APIView):
    """The member-facing "Downloads" page for one device model -- only
    builds an admin has left active, read-only."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        images = FirmwareImage.objects.filter(is_active=True)
        if not _has_stock_access(request.user):
            images = images.exclude(device_model__in=RESTRICTED_DEVICE_MODELS)
        device_model = request.query_params.get("device_model")
        if device_model:
            images = images.filter(device_model=device_model)
        return Response([serialize_firmware_image(img, request) for img in images])


class StockFirmwareView(APIView):
    """The ChromeFi Flasher's "Chromefi-rts tool" (return to stock) fetches
    COMFAST's stock image here. The Flasher reads the license key and
    device ID off the router itself over SSH and sends them; the image
    comes back only when that license is activated on that router and is
    active (downloads.services.authorize_stock_firmware). Only admin and
    technician accounts may ask, and every issue is logged against that
    person."""

    permission_classes = (IsAdminOrTechnician,)

    def post(self, request):
        body = StockFirmwareRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        device_id = body.validated_data["device_id"]
        try:
            image, license_obj = authorize_stock_firmware(
                license_key=body.validated_data["license_key"], device_id=device_id
            )
        except StockFirmwareRefused as exc:
            return Response(
                {"allowed": False, "reason": exc.reason, "status": exc.license_status or None},
                status=status.HTTP_403_FORBIDDEN,
            )
        except StockFirmwareUnavailable:
            return Response(
                {"detail": "No stock firmware has been published."}, status=status.HTTP_404_NOT_FOUND
            )

        log_activity(
            actor=request.user,
            verb=ActivityVerb.STOCK_FIRMWARE_ISSUED,
            target_label=license_obj.alias or license_obj.license_key,
            detail=f"Device {device_id}, stock image {image.version or image.original_filename}",
        )
        response = _file_response(image)
        response["X-Firmware-Version"] = image.version
        return response


class StockFirmwareReleaseView(APIView):
    """The Flasher's return-to-stock tool frees the router's license here,
    right before it starts writing stock (downloads.services.
    release_license_for_stock). Logged, so it's emailed like every other
    activity."""

    permission_classes = (IsAdminOrTechnician,)

    def post(self, request):
        body = StockFirmwareRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        device_id = body.validated_data["device_id"]
        try:
            license_obj = release_license_for_stock(
                license_key=body.validated_data["license_key"], device_id=device_id
            )
        except StockFirmwareRefused as exc:
            return Response({"released": False, "reason": exc.reason}, status=status.HTTP_403_FORBIDDEN)
        log_activity(
            actor=request.user,
            verb=ActivityVerb.MACHINE_RETURNED_TO_STOCK,
            target_label=license_obj.alias or license_obj.license_key,
            detail=f"Device {device_id} returned to COMFAST stock; license {license_obj.license_key} "
            "is free to activate on another machine",
        )
        return Response({"released": True})

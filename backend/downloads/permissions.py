import hmac

from django.conf import settings
from rest_framework import permissions


class HasFirmwareIngestToken(permissions.BasePermission):
    """Machine-to-machine auth for the firmware-build CI pipeline (a
    separate GitHub repo building the router .bin/ESP32 firmware, not a
    signed-in ChromeFi Manager user) -- a shared secret in a header, not
    session auth, so there's no cookie/CSRF entanglement to worry about
    (see FirmwareIngestView's authentication_classes = ()). Fails closed if
    the setting is blank, so a misconfigured/unset token can never mean
    "anyone gets in"."""

    def has_permission(self, request, view):
        expected = settings.FIRMWARE_CI_INGEST_TOKEN
        if not expected:
            return False
        provided = request.headers.get("X-Firmware-Ingest-Token", "")
        return hmac.compare_digest(provided, expected)

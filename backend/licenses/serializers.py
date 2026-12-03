from django.utils import timezone
from rest_framework import serializers

from licenses.models import (
    TRIAL_DURATION,
    DeviceTrialRecord,
    License,
    LicenseOffer,
    LicenseStatus,
    LicenseTransferLog,
    LicenseTransferOffer,
    TransferOfferStatus,
)
from licenses.services import firmware_update_available, latest_router_firmware_version


def _firmware_fields(firmware_version: str, latest_firmware: str) -> dict:
    return {
        "firmwareVersion": firmware_version,
        "latestFirmwareVersion": latest_firmware,
        # True / False, or None when the router hasn't reported a version.
        "updateAvailable": firmware_update_available(firmware_version, latest_firmware),
    }


def serialize_license(license_obj: License, *, latest_firmware: str | None = None) -> dict:
    """latest_firmware: the latest published router version, looked up once
    by list views and passed in; looked up here when omitted."""
    if latest_firmware is None:
        latest_firmware = latest_router_firmware_version()
    return {
        "id": license_obj.id,
        "licenseKey": license_obj.license_key,
        "ownerEmail": license_obj.owner.email if license_obj.owner_id else None,
        "ownerName": license_obj.owner.name if license_obj.owner_id else None,
        "deviceId": license_obj.device_id,
        "plan": license_obj.plan,
        "status": license_obj.status,
        # True while a transfer offer is awaiting the recipient's
        # Accept/Decline -- the sender's own list surfaces this as a
        # "pending" indicator even though License.status/owner haven't
        # actually changed yet (see licenses.services.create_transfer_offer).
        "hasPendingTransfer": license_obj.transfer_offers.filter(
            status=TransferOfferStatus.PENDING
        ).exists(),
        "issuedAt": license_obj.issued_at.isoformat(),
        "expiresAt": license_obj.expires_at.isoformat() if license_obj.expires_at else None,
        "lastValidatedAt": (
            license_obj.last_validated_at.isoformat() if license_obj.last_validated_at else None
        ),
        **_firmware_fields(license_obj.firmware_version, latest_firmware),
        "notes": license_obj.notes,
    }


def serialize_trial_record(
    record: DeviceTrialRecord, *, linked_license: License | None, latest_firmware: str = ""
) -> dict:
    """linked_license is whatever License row (if any) this same MAC has
    since activated -- passed in by the view rather than queried here so a
    list of these can be built with one extra query total instead of one
    per row."""
    ends_at = record.trial_started_at + TRIAL_DURATION
    return {
        "id": record.id,
        "deviceMac": record.device_mac,
        "trialStartedAt": record.trial_started_at.isoformat(),
        "trialEndsAt": ends_at.isoformat(),
        "isExpired": timezone.now() >= ends_at,
        "firstSeenAt": record.created_at.isoformat(),
        "licenseKey": linked_license.license_key if linked_license else None,
        "licenseStatus": linked_license.status if linked_license else None,
        **_firmware_fields(record.firmware_version, latest_firmware),
    }


class LicenseGenerateSerializer(serializers.Serializer):
    count = serializers.IntegerField(min_value=1, max_value=100)


class LicenseStatusUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=LicenseStatus.choices)


def _firmware_version_field() -> serializers.CharField:
    # Optional: firmware older than this field doesn't send it. Public,
    # unauthenticated endpoints, so only version-label characters get in.
    return serializers.RegexField(
        r"^[A-Za-z0-9._+-]*$", max_length=50, required=False, allow_blank=True, default=""
    )


class LicenseValidateSerializer(serializers.Serializer):
    license_key = serializers.CharField()
    device_id = serializers.CharField()
    firmware_version = _firmware_version_field()


class DeviceTrialSeenSerializer(serializers.Serializer):
    device_id = serializers.CharField(max_length=32)
    firmware_version = _firmware_version_field()
    # Unix epoch seconds, matching the router's own `now()` (date +%s) --
    # not a DateTimeField, since the firmware side has no ISO formatting
    # helper and plain integer arithmetic is all license.sh already does.
    # Bounded well inside datetime's own range (public, unauthenticated
    # endpoint) so a wildly out-of-range value 400s here instead of
    # datetime.fromtimestamp raising further down in the view.
    started_at = serializers.IntegerField(min_value=0, max_value=4102444800)  # 2100-01-01 UTC


class LicenseActivateSerializer(serializers.Serializer):
    license_key = serializers.CharField()
    device_id = serializers.CharField()
    email = serializers.EmailField()
    password = serializers.CharField(trim_whitespace=False)


class LicenseTransferSerializer(serializers.Serializer):
    owner_id = serializers.IntegerField()
    note = serializers.CharField(max_length=255, required=False, allow_blank=True)


class LicenseBulkTransferSerializer(serializers.Serializer):
    license_ids = serializers.ListField(
        child=serializers.IntegerField(), min_length=1, max_length=500
    )
    owner_id = serializers.IntegerField()
    note = serializers.CharField(max_length=255, required=False, allow_blank=True)


def serialize_transfer_log(log: LicenseTransferLog) -> dict:
    return {
        "id": log.id,
        "licenseId": log.license_id,
        "licenseKey": log.license.license_key,
        "fromOwnerEmail": log.from_owner.email if log.from_owner_id else None,
        "toOwnerEmail": log.to_owner.email if log.to_owner_id else None,
        "performedByEmail": log.performed_by_email,
        "note": log.note,
        "createdAt": log.created_at.isoformat(),
    }


def serialize_transfer_offer(offer: LicenseTransferOffer) -> dict:
    return {
        "id": offer.id,
        "licenseId": offer.license_id,
        "licenseKey": offer.license.license_key,
        "fromOwnerEmail": offer.from_owner.email if offer.from_owner_id else None,
        "note": offer.note,
        "status": offer.status,
        "createdAt": offer.created_at.isoformat(),
        "respondedAt": offer.responded_at.isoformat() if offer.responded_at else None,
    }


def serialize_offer(offer: LicenseOffer) -> dict:
    return {
        "id": offer.id,
        "name": offer.name,
        "description": offer.description,
        "pricePhp": str(offer.price_php),
        "durationDays": offer.duration_days,
        "isActive": offer.is_active,
    }


class LicenseOfferWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    description = serializers.CharField(max_length=255, required=False, allow_blank=True)
    price_php = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    duration_days = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    is_active = serializers.BooleanField(required=False, default=True)

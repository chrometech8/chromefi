from django.utils import timezone
from rest_framework import serializers

from licenses.models import (
    ALIAS_MAX_LENGTH,
    TRIAL_DURATION,
    DeviceTrialRecord,
    License,
    LicenseOffer,
    LicenseStatus,
    LicenseTransferLog,
    LicenseTransferOffer,
    TransferOfferStatus,
)
from licenses.services import (
    firmware_update_available,
    latest_router_firmware_version,
    machine_issues,
    machine_online,
    remote_update_state,
)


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
        "alias": license_obj.alias,
        # Whether a copy is on record, never the password itself: that's
        # read one at a time through the reveal endpoint.
        "routerPasswordSavedAt": (
            license_obj.router_admin_password_updated_at.isoformat()
            if license_obj.router_admin_password_updated_at
            else None
        ),
        "coinslotSecretSavedAt": (
            license_obj.coinslot_shared_secret_updated_at.isoformat()
            if license_obj.coinslot_shared_secret_updated_at
            else None
        ),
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
        **_machine_fields(license_obj),
        "notes": license_obj.notes,
    }


# Router status report fields, stored snake_case (as the router sends them)
# and served camelCase.
_STATUS_KEYS = {
    "uptime_secs": "uptimeSecs",
    "load_1m": "load1m",
    "mem_total_kb": "memTotalKb",
    "mem_available_kb": "memAvailableKb",
    "storage_total_kb": "storageTotalKb",
    "storage_used_kb": "storageUsedKb",
    "wifi_clients": "wifiClients",
    "active_sessions": "activeSessions",
    "wan_up": "wanUp",
    "wan_proto": "wanProto",
    "wan_ip": "wanIp",
    "wan_uptime_secs": "wanUptimeSecs",
    "coinslot_online": "coinslotOnline",
    "portal_ok": "portalOk",
    "cpu_pct": "cpuPct",
    "cpu_count": "cpuCount",
    "oom_kills": "oomKills",
    "dhcp_leases": "dhcpLeases",
    "dhcp_pool_size": "dhcpPoolSize",
    "wan_carrier": "wanCarrier",
    "firewall_ok": "firewallOk",
    "guard_ok": "guardOk",
    "dns_ok": "dnsOk",
    "temp_c": "tempC",
}


def _machine_fields(license_obj: License) -> dict:
    """Heartbeat-driven fields: the router's last status report and the
    state of a remote "Update now". All empty for routers whose firmware
    predates the heartbeat."""
    status = license_obj.device_status or {}
    return {
        "lastHeartbeatAt": (
            license_obj.last_heartbeat_at.isoformat() if license_obj.last_heartbeat_at else None
        ),
        "online": machine_online(license_obj),
        "issues": machine_issues(license_obj),
        "deviceStatus": {out: status[key] for key, out in _STATUS_KEYS.items() if key in status} or None,
        "remoteUpdate": {
            "supported": license_obj.last_heartbeat_at is not None,
            "state": remote_update_state(license_obj),
            "targetVersion": license_obj.update_target_version,
            "requestedAt": (
                license_obj.update_requested_at.isoformat() if license_obj.update_requested_at else None
            ),
            "error": license_obj.update_error,
        },
    }


def serialize_trial_record(
    record: DeviceTrialRecord, *, linked_license: License | None, latest_firmware: str = ""
) -> dict:
    """linked_license is whatever License row (if any) this same MAC has
    since activated -- passed in by the view rather than queried here so a
    list of these can be built with one extra query total instead of one
    per row.

    The machine's version comes from that license when it has one: a trial
    record's version is only what the router reported when its trial began
    (it reports there once), while the license's is refreshed by every
    heartbeat and license check - the same value the Active page shows."""
    ends_at = record.trial_started_at + TRIAL_DURATION
    firmware_version = record.firmware_version
    if linked_license is not None and linked_license.firmware_version:
        firmware_version = linked_license.firmware_version
    return {
        "id": record.id,
        "deviceMac": record.device_mac,
        "trialStartedAt": record.trial_started_at.isoformat(),
        "trialEndsAt": ends_at.isoformat(),
        "isExpired": timezone.now() >= ends_at,
        "firstSeenAt": record.created_at.isoformat(),
        "licenseKey": linked_license.license_key if linked_license else None,
        "licenseStatus": linked_license.status if linked_license else None,
        **_firmware_fields(firmware_version, latest_firmware),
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


def alias_field(**kwargs) -> serializers.CharField:
    # A machine alias (License.alias). The router builds its JSON by hand
    # and shows the alias in its own pages, so no quotes, backslashes or
    # control characters; anything else (accents, ñ, emoji) is fine.
    return serializers.RegexField(
        r'^[^"\\\x00-\x1f\x7f]*$',
        max_length=ALIAS_MAX_LENGTH,
        allow_blank=True,
        error_messages={"invalid": "Use letters, numbers and punctuation, without quotes or backslashes."},
        **kwargs,
    )


class LicenseValidateSerializer(serializers.Serializer):
    license_key = serializers.CharField()
    device_id = serializers.CharField()
    firmware_version = _firmware_version_field()


class DeviceStatusSerializer(serializers.Serializer):
    """One router status report (firmware's device-status.sh). Every field
    typed and bounded: this arrives on a public endpoint, so nothing but
    these values is ever stored. All optional, so a router missing one
    (e.g. no WAN yet) still reports the rest."""

    uptime_secs = serializers.IntegerField(min_value=0, max_value=10**9, required=False)
    load_1m = serializers.FloatField(min_value=0, max_value=1000, required=False)
    mem_total_kb = serializers.IntegerField(min_value=0, max_value=2**40, required=False)
    mem_available_kb = serializers.IntegerField(min_value=0, max_value=2**40, required=False)
    storage_total_kb = serializers.IntegerField(min_value=0, max_value=2**40, required=False)
    storage_used_kb = serializers.IntegerField(min_value=0, max_value=2**40, required=False)
    wifi_clients = serializers.IntegerField(min_value=0, max_value=100_000, required=False)
    active_sessions = serializers.IntegerField(min_value=0, max_value=100_000, required=False)
    wan_up = serializers.BooleanField(required=False)
    wan_proto = serializers.RegexField(r"^[a-z0-9_-]*$", max_length=16, required=False, allow_blank=True)
    wan_ip = serializers.IPAddressField(required=False, allow_blank=True)
    wan_uptime_secs = serializers.IntegerField(min_value=0, max_value=10**9, required=False)
    coinslot_online = serializers.BooleanField(required=False)
    portal_ok = serializers.BooleanField(required=False)
    cpu_pct = serializers.IntegerField(min_value=0, max_value=100, required=False)
    cpu_count = serializers.IntegerField(min_value=1, max_value=1024, required=False)
    oom_kills = serializers.IntegerField(min_value=0, max_value=10**6, required=False)
    dhcp_leases = serializers.IntegerField(min_value=0, max_value=100_000, required=False)
    dhcp_pool_size = serializers.IntegerField(min_value=0, max_value=100_000, required=False)
    wan_carrier = serializers.BooleanField(required=False)
    firewall_ok = serializers.BooleanField(required=False)
    guard_ok = serializers.BooleanField(required=False)
    dns_ok = serializers.BooleanField(required=False)
    temp_c = serializers.IntegerField(min_value=-50, max_value=200, required=False)


class HeartbeatSerializer(serializers.Serializer):
    license_key = serializers.CharField(max_length=64)
    device_id = serializers.CharField(max_length=255)
    firmware_version = _firmware_version_field()
    status = DeviceStatusSerializer(required=False)
    # Set by the router when an update it was sent failed before flashing
    # (download, image check); a short fixed message from the firmware.
    update_error = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    # Only when the alias was changed on the router and not yet delivered
    # (see licenses.services.record_heartbeat); absent otherwise.
    alias = alias_field(required=False)
    # Only after the router's admin page password was changed or reset;
    # absent otherwise. Kept exactly as typed: no trimming.
    admin_password = serializers.CharField(required=False, max_length=128, trim_whitespace=False)
    # The ESP32 coinslot's shared secret, whenever it differs from the copy
    # this Manager last confirmed; absent otherwise. The router accepts only
    # these characters (the ESP32 sends it in a query string).
    shared_secret = serializers.RegexField(r"^[A-Za-z0-9_-]+$", required=False, max_length=128)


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
    # The machine's name, from the router's activation form; blank keeps
    # the current one.
    alias = alias_field(required=False, default="")


class MachineAliasSerializer(serializers.Serializer):
    alias = alias_field()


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

import datetime
import secrets
import string

from django.conf import settings
from django.db import models

# Must match TRIAL_DAYS in chromefi-firmware's own
# openwrt/rootfs/etc/pisowifi/license.sh -- that's what actually enforces
# the trial on-device; this is only used here to show admins when a
# DeviceTrialRecord's trial is expected to end (or already has).
TRIAL_DURATION = datetime.timedelta(days=3)


class LicenseStatus(models.TextChoices):
    # No TRIAL state here -- a key generated in ChromeFi Manager is a real,
    # lifetime license the moment it exists. (The PisoWifi device's own
    # 3-day grace period before it needs one of these keys is tracked
    # entirely on-device and never touches this model at all.)
    ACTIVE = "active", "Active"
    SUSPENDED = "suspended", "Suspended"
    EXPIRED = "expired", "Expired"
    REVOKED = "revoked", "Revoked"


# "CF" + 12 alphanumeric chars, 14 total -- short enough to type into the
# PisoWifi device's own License Activation form by hand, unlike the old
# dash-grouped hex key (kept working for any already-issued key, since
# nothing downstream validates format, only exact match).
_KEY_ALPHABET = string.ascii_uppercase + string.digits
_KEY_PREFIX = "CF"
_KEY_RANDOM_LENGTH = 12


def generate_license_key() -> str:
    suffix = "".join(secrets.choice(_KEY_ALPHABET) for _ in range(_KEY_RANDOM_LENGTH))
    return f"{_KEY_PREFIX}{suffix}"


# Machine alias: the owner's label, typed on the router too, which sends it
# inside a hand-built JSON body - so no quotes, backslashes or control
# characters (see serializers.alias_field).
ALIAS_MAX_LENGTH = 60


class License(models.Model):
    license_key = models.CharField(
        max_length=64, unique=True, default=generate_license_key, editable=False
    )
    # Who this key is for -- set via the Transfer action (searched up by
    # email), not typed in free text. Required before the key can be
    # activated (see licenses.services.activate_license); SET_NULL rather
    # than CASCADE so deleting an account doesn't silently delete the
    # license history tied to it.
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="licenses",
    )
    # Blank until the PisoWifi device itself sends its MAC on first
    # activation (licenses.services.activate_license) -- never typed in by
    # an admin. Many rows can share the blank value (freshly generated,
    # not yet activated), so uniqueness is only enforced once it's set --
    # see the partial unique constraint below.
    device_id = models.CharField(
        max_length=255,
        blank=True,
        default="",
        help_text="The PisoWifi router's own MAC address -- set automatically when the device activates "
        "this key.",
    )
    # The owner's own name for the machine ("Branch 2 - Market"), shown on
    # the Machines pages. Given in the router's License Activation form and
    # editable afterwards from either side - the Machines page here or the
    # router's System page - kept in step by the heartbeat
    # (licenses.services.record_heartbeat).
    alias = models.CharField(max_length=ALIAS_MAX_LENGTH, blank=True, default="")
    plan = models.CharField(max_length=100, blank=True)
    status = models.CharField(
        max_length=32, choices=LicenseStatus.choices, default=LicenseStatus.ACTIVE
    )
    issued_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(
        null=True, blank=True, help_text="Blank means it never expires."
    )
    last_validated_at = models.DateTimeField(null=True, blank=True)
    # The ChromeFi firmware version the router reported on its last
    # check-in (licenses.services.validate_license). Blank until a router
    # running firmware new enough to send it checks in. Compared against
    # the latest published router image to flag machines that need an
    # update (licenses.services.firmware_update_available).
    firmware_version = models.CharField(max_length=50, blank=True, default="")
    # The router's own heartbeat (licenses.services.record_heartbeat), every
    # few minutes from firmware new enough to send one: when it last
    # reported, and what it reported (uptime, load, memory, WAN, clients...;
    # see serializers.DeviceStatusSerializer for the fields). Null / empty
    # for routers on older firmware, which also means no remote updates.
    last_heartbeat_at = models.DateTimeField(null=True, blank=True)
    device_status = models.JSONField(default=dict, blank=True)
    # Remote "Update now" (licenses.services.request_firmware_update): the
    # version asked for, when, and when the router was told. Cleared once
    # the router reports that version or fails; update_error keeps why the
    # last attempt failed.
    update_target_version = models.CharField(max_length=50, blank=True, default="")
    update_requested_at = models.DateTimeField(null=True, blank=True)
    update_sent_at = models.DateTimeField(null=True, blank=True)
    update_error = models.CharField(max_length=200, blank=True, default="")
    # A copy of the router's local admin page password, for an owner who
    # forgets it: sent by the router's heartbeat whenever it's changed there
    # (or reset to the default). Encrypted (licenses.sealing), never in a
    # list response; read one at a time through the reveal endpoint, which
    # logs each read. Blank until the router first reports one.
    router_admin_password = models.TextField(blank=True, default="")
    router_admin_password_updated_at = models.DateTimeField(null=True, blank=True)
    # A copy of the shared secret pairing the machine's ESP32 coinslot with
    # the router (generated by the Flasher, pasted on the router's Settings
    # page), so the coinslot can be re-provisioned without opening the
    # router: sent by the heartbeat whenever it differs from what the
    # Manager last confirmed. Encrypted and revealed like
    # router_admin_password. Blank until the router first reports one.
    coinslot_shared_secret = models.TextField(blank=True, default="")
    coinslot_shared_secret_updated_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ("-issued_at",)
        constraints = (
            models.UniqueConstraint(
                fields=["device_id"],
                condition=~models.Q(device_id=""),
                name="license_device_id_unique_when_set",
            ),
        )

    def __str__(self) -> str:
        owner_label = self.owner.email if self.owner_id else "unassigned"
        return f"{self.license_key} ({owner_label})"


class LicenseOffer(models.Model):
    """A named, priced plan an admin can pick when issuing a license (e.g.
    LITE / PRO) -- decoupled from License.plan (still free text) so existing
    licenses never need updating when an offer's price or name changes."""

    name = models.CharField(max_length=100, unique=True)
    description = models.CharField(max_length=255, blank=True)
    price_php = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    duration_days = models.PositiveIntegerField(
        null=True, blank=True, help_text="Blank means the issued license never expires."
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("name",)

    def __str__(self) -> str:
        return self.name


class TransferOfferStatus(models.TextChoices):
    PENDING = "pending", "Pending"
    ACCEPTED = "accepted", "Accepted"
    DECLINED = "declined", "Declined"


class LicenseTransferOffer(models.Model):
    """A transfer doesn't move ownership immediately -- it creates one of
    these, and the recipient has to Accept it (see
    licenses.services.accept_transfer_offer) before License.owner actually
    changes. Declining, or just never responding, leaves the license
    exactly where it was. Only one PENDING offer can exist per license at
    a time (enforced in licenses.services.create_transfer_offer) --
    accepting or declining it is what allows a new one to be sent."""

    license = models.ForeignKey(License, on_delete=models.CASCADE, related_name="transfer_offers")
    from_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    to_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="incoming_license_offers"
    )
    # Who actually clicked Transfer -- may be an admin acting on someone
    # else's behalf, or the owner themselves (self-service). Distinct from
    # from_owner/to_owner (who's deciding/receiving): an admin assigning a
    # freshly-generated, still-unowned key has from_owner=None, so without
    # this field there'd be no way to tell "ChromeFi Manager staff handed
    # this out" apart from "one member sent it to another" -- see
    # licenses.views.LicenseTransferLogListView, which hides admin-
    # initiated transfers from a member's own transfer-log view.
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    note = models.CharField(max_length=255, blank=True)
    status = models.CharField(
        max_length=16, choices=TransferOfferStatus.choices, default=TransferOfferStatus.PENDING
    )
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"{self.license.license_key} -> {self.to_user.email} ({self.status})"


class LicenseTransferLog(models.Model):
    """One row per completed license transfer (owner reassignment) -- an
    audit trail, not the current state (License.owner itself holds that).
    Never edited or deleted once written. Transferring also releases the
    license's device_id (see licenses.services.assign_license_owner), so
    the new owner's own device can claim it fresh on next activation."""

    license = models.ForeignKey(License, on_delete=models.CASCADE, related_name="transfer_logs")
    from_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    to_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    performed_by_email = models.EmailField(blank=True)
    # Copied from the originating LicenseTransferOffer.created_by -- who
    # actually sent the transfer, which (per accept_transfer_offer)
    # performed_by_email above can't tell you, since that's always
    # whoever accepted it (the recipient), not whoever sent it.
    initiated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self) -> str:
        from_label = self.from_owner.email if self.from_owner_id else "unassigned"
        to_label = self.to_owner.email if self.to_owner_id else "unassigned"
        return f"{self.license.license_key}: {from_label} -> {to_label}"


class DeviceTrialRecord(models.Model):
    """One row per PisoWifi router that's ever reported a local trial
    start -- the server-side anchor that survives a factory-reset-style
    reflash wiping the router's own local trial stamp (its device_mac is
    read from hardware and can't change via any software reflash, unlike
    everything else a factory reset wipes). Written/read by
    licenses.services.record_device_trial_seen, called from
    licenses.views.DeviceTrialSeenView -- see that service function for
    why trial_started_at is never moved later once set."""

    device_mac = models.CharField(max_length=32, unique=True)
    trial_started_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    # Firmware version reported with the router's latest trial-seen call
    # (blank for firmware too old to send it), same meaning as
    # License.firmware_version.
    firmware_version = models.CharField(max_length=50, blank=True, default="")

    def __str__(self) -> str:
        return f"{self.device_mac} (trial started {self.trial_started_at.isoformat()})"

from django.conf import settings
from django.db import models


class ActivityVerb(models.TextChoices):
    """What happened -- one value per distinct, notable action this app
    already performs. Deliberately NOT every possible action: a router's
    own periodic license re-validation (licenses.services.validate_license)
    has no verb here, same reasoning Nexus's own activity_log leaves out a
    read-only health check -- it isn't "something happened", it's routine
    polling, and logging/alerting on it would drown out everything else."""

    LICENSE_GENERATED = "license_generated", "License generated"
    LICENSE_ACTIVATED = "license_activated", "License activated"
    LICENSE_STATUS_CHANGED = "license_status_changed", "License status changed"
    LICENSE_DEVICE_RELEASED = "license_device_released", "License device released"
    LICENSE_TRANSFERRED = "license_transferred", "License transferred"
    LICENSE_PURCHASED = "license_purchased", "License purchased"
    MEMBER_INVITED = "member_invited", "Member invited"
    MEMBER_ROLE_CHANGED = "member_role_changed", "Member role changed"
    MEMBER_BLOCKED = "member_blocked", "Member blocked"
    MEMBER_UNBLOCKED = "member_unblocked", "Member unblocked"
    MEMBER_DISTRIBUTOR_CHANGED = "member_distributor_changed", "Member distributor status changed"
    MEMBER_IMPERSONATION_STARTED = "member_impersonation_started", "Admin started impersonating member"
    MEMBER_IMPERSONATION_ENDED = "member_impersonation_ended", "Admin stopped impersonating member"
    FIRMWARE_PUBLISHED = "firmware_published", "Firmware published"
    FIRMWARE_UPDATE_REQUESTED = "firmware_update_requested", "Machine firmware update requested"
    MACHINE_RENAMED = "machine_renamed", "Machine renamed"
    ROUTER_PASSWORD_SAVED = "router_password_saved", "Router admin password saved"
    ROUTER_PASSWORD_VIEWED = "router_password_viewed", "Router admin password viewed"
    COINSLOT_SECRET_SAVED = "coinslot_secret_saved", "Coinslot shared secret saved"
    COINSLOT_SECRET_VIEWED = "coinslot_secret_viewed", "Coinslot shared secret viewed"
    STOCK_FIRMWARE_ISSUED = "stock_firmware_issued", "Stock firmware issued for return to stock"
    MACHINE_RETURNED_TO_STOCK = "machine_returned_to_stock", "Machine returned to stock, license freed"


class ActivityEntry(models.Model):
    """One row per notable action across the app -- written at the point
    of action (in the view that just completed it), not computed later
    from each model's own current state, so there's a real history even
    for things a later action overwrites (e.g. a license's status column
    only ever shows what it is *now*, not every change it's been through).
    Also what makes alerting generic: alerts.services.send_alert_for_activity
    is called once from log_activity() below for every entry, so a new
    notable action becomes alertable for free the moment it logs one of
    these -- no second "which actions also need an email" list to keep in
    sync with this one."""

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )
    verb = models.CharField(max_length=32, choices=ActivityVerb.choices)
    # The human-readable subject of the action, e.g. a license key or a
    # member's email -- free text, not a FK, since the real record can be
    # edited or deleted later and this is a historical record of what it
    # was called at the time.
    target_label = models.CharField(max_length=255)
    # TextField (not a short CharField) so this can hold a newline-joined
    # list -- e.g. every license key from one "Generate" call -- not just
    # a one-line note like "Role set to admin". alerts.services.
    # send_alert_for_activity splits this on newlines into one summary
    # bullet per line; a single-line detail (the common case) still works
    # unchanged since splitting a one-line string just yields that line.
    detail = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "activity entries"

    def __str__(self) -> str:
        return f"{self.verb}: {self.target_label}"

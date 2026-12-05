import datetime
import re
from typing import NamedTuple

from django.contrib.auth import authenticate
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from downloads.models import DeviceModel, FirmwareImage
from licenses.models import (
    DeviceTrialRecord,
    License,
    LicenseStatus,
    LicenseTransferLog,
    LicenseTransferOffer,
    TransferOfferStatus,
)
from licenses.sealing import seal, unseal


class DeviceAlreadyLicensed(Exception):
    pass


class LicenseNotFound(Exception):
    pass


class InvalidCredentials(Exception):
    pass


class LicenseNotActivatable(Exception):
    def __init__(self, status: str):
        self.status = status
        super().__init__(status)


class LicenseNotTransferable(Exception):
    def __init__(self, status: str):
        self.status = status
        super().__init__(status)


class TransferAlreadyPending(Exception):
    pass


class SameOwnerTransfer(Exception):
    pass


class OfferNotPending(Exception):
    pass


class NotYourOffer(Exception):
    pass


def generate_licenses(*, count: int) -> list[License]:
    """Bulk-creates `count` blank license keys -- no owner, no device yet.
    An admin assigns one to a customer afterwards via the Transfer action
    (licenses list, searched up by email), and the device itself supplies
    its own MAC the first time it activates (see activate_license)."""
    return License.objects.bulk_create([License() for _ in range(count)])


def set_license_status(*, license_obj: License, status: str) -> License:
    license_obj.status = status
    license_obj.save()
    return license_obj


def release_license_device(*, license_obj: License) -> License:
    """Unbinds whatever device currently holds this license ("Revoke" on
    the owner's own Machines page, or an admin cleanup) -- keeps the owner
    and status untouched, just clears device_id so the key is free to be
    activated again. The machine that was using it finds out on its own
    next check-in: licenses.services.validate_license / activate_license
    both compare against device_id, so a now-blank value simply stops
    matching that MAC and the device 404s as "not_found" -- exactly like a
    key that never existed for it, which (per licenses/license-check.sh on
    the PisoWifi side) makes the device fall back to its own local
    trial-expiry math instead of staying "active" forever."""
    if license_obj.device_id:
        license_obj.device_id = ""
        license_obj.save(update_fields=["device_id"])
    return license_obj


# A license is only usable (can be activated, transferred, or counted as
# "valid" to a device) while its status is literally ACTIVE. EXPIRED was
# previously missing from this check -- an admin manually setting status
# to "expired" (not just the date-based auto-expiry below) had no actual
# effect on usability, which contradicted its own label. Flipping status
# back to ACTIVE (the admin's own status dropdown) is what undoes any of
# these -- nothing else needs to be touched for a license to become fully
# usable again everywhere these checks run.
UNUSABLE_STATUSES = (LicenseStatus.SUSPENDED, LicenseStatus.EXPIRED, LicenseStatus.REVOKED)


def is_license_usable(license_obj: License) -> bool:
    if license_obj.status in UNUSABLE_STATUSES:
        return False
    return not (license_obj.expires_at and license_obj.expires_at <= timezone.now())


# Every licensed machine today is this router model; a second model would
# need its own reported model to pick the right image here.
ROUTER_DEVICE_MODEL = DeviceModel.COMFAST_EW71

_VERSION_RE = re.compile(r"\d+(?:\.\d+)*")


def latest_router_firmware_version() -> str:
    """Version label of the newest active router image -- the same one the
    router's own Firmware Update check is offered (downloads.views.
    LatestFirmwareImageView). Blank when nothing is published."""
    image = (
        FirmwareImage.objects.filter(device_model=ROUTER_DEVICE_MODEL, is_active=True)
        .order_by("-uploaded_at")
        .only("version")
        .first()
    )
    return image.version.strip() if image else ""


def _version_tuple(version: str) -> tuple[int, ...] | None:
    match = _VERSION_RE.fullmatch(version.strip().lstrip("vV"))
    return tuple(int(part) for part in match.group(0).split(".")) if match else None


def firmware_update_available(current: str, latest: str) -> bool | None:
    """True if a machine on `current` should update to `latest`. None when
    the machine hasn't reported a version (firmware older than the check-in
    that sends it), so callers can say "unknown" rather than guess. Numeric
    versions compare part by part (1.0.9 < 1.0.18); anything else falls
    back to "differs", which is what the router's own update check does."""
    current, latest = current.strip(), latest.strip()
    if not current:
        return None
    if not latest:
        return False
    a, b = _version_tuple(current), _version_tuple(latest)
    if a is None or b is None:
        return current != latest
    width = max(len(a), len(b))
    return a + (0,) * (width - len(a)) < b + (0,) * (width - len(b))


@transaction.atomic
def validate_license(*, license_key: str, device_id: str, firmware_version: str = "") -> License:
    """Called by the router itself on boot and periodically after -- the one
    place "is this device still licensed" gets decided, so the admin list's
    own status column and a router's own go/no-go check can never disagree
    about what ACTIVE-but-past-expires_at actually means."""
    try:
        license_obj = License.objects.select_for_update().get(license_key=license_key)
    except License.DoesNotExist:
        raise LicenseNotFound from None
    if license_obj.device_id != device_id:
        raise LicenseNotFound

    # Auto-expire on the router's own check-in, not just when an admin next
    # opens the record -- otherwise the dashboard could keep showing
    # "active" indefinitely for a license nobody has looked at since it
    # lapsed.
    if (
        license_obj.status == LicenseStatus.ACTIVE
        and license_obj.expires_at
        and license_obj.expires_at <= timezone.now()
    ):
        license_obj.status = LicenseStatus.EXPIRED

    license_obj.last_validated_at = timezone.now()
    # Older firmware doesn't send it: keep whatever was last reported.
    if firmware_version:
        license_obj.firmware_version = firmware_version
    license_obj.save()
    return license_obj


@transaction.atomic
def activate_license(
    *, license_key: str, device_id: str, email: str, password: str, alias: str = ""
) -> License:
    """Called by the PisoWifi device itself once its 3-day local trial has
    lapsed (System > License Activation): the operator supplies a license
    key plus their own ChromeFi Manager account credentials, and the
    device forwards its own MAC automatically -- never typed in by anyone.
    Requires the key to already be assigned (via the Transfer action) to
    the exact account authenticating here; the first device to activate an
    assigned-but-unclaimed key binds device_id permanently (until the next
    Transfer clears it), same as validate_license checks from then on.
    Mirrors validate_license's not-found/mismatch handling throughout --
    never reveals which specific check failed."""
    user = authenticate(username=email, password=password)
    if user is None:
        raise InvalidCredentials

    try:
        license_obj = License.objects.select_for_update().get(license_key=license_key)
    except License.DoesNotExist:
        raise LicenseNotFound from None

    if license_obj.owner_id is None or license_obj.owner_id != user.id:
        raise LicenseNotFound

    if license_obj.status in UNUSABLE_STATUSES:
        raise LicenseNotActivatable(license_obj.status)
    # Past its expires_at but not marked yet (validate_license marks it on
    # the next check-in): as unusable as one already marked expired.
    if not is_license_usable(license_obj):
        raise LicenseNotActivatable(LicenseStatus.EXPIRED)

    update_fields = ["status", "last_validated_at"]
    if license_obj.device_id:
        if license_obj.device_id != device_id:
            raise LicenseNotFound
    else:
        if License.objects.filter(device_id=device_id).exclude(pk=license_obj.pk).exists():
            raise DeviceAlreadyLicensed(device_id)
        license_obj.device_id = device_id
        update_fields.append("device_id")

    # Blank (none typed, or a router re-activating after a reset) keeps the
    # alias the machine already has.
    if alias:
        license_obj.alias = alias
        update_fields.append("alias")

    license_obj.status = LicenseStatus.ACTIVE
    license_obj.last_validated_at = timezone.now()
    license_obj.save(update_fields=update_fields)
    return license_obj


@transaction.atomic
def assign_license_owner(
    *,
    license_obj: License,
    owner: User,
    performed_by_email: str,
    initiated_by: User | None = None,
    note: str = "",
) -> License:
    """The actual reassignment -- only ever called from
    accept_transfer_offer once the recipient has agreed to it, never
    directly from a view. Writes one LicenseTransferLog row first so the
    audit trail always has the "before" owner even if something below
    fails. Releases device_id so the new owner's own device can claim it
    fresh on next activation -- "transfer" means handing the key to
    someone else's machine, not just relabeling whichever device already
    holds it."""
    LicenseTransferLog.objects.create(
        license=license_obj,
        from_owner=license_obj.owner,
        to_owner=owner,
        performed_by_email=performed_by_email,
        initiated_by=initiated_by,
        note=note,
    )
    license_obj.owner = owner
    license_obj.device_id = ""
    license_obj.save(update_fields=["owner", "device_id"])
    return license_obj


@transaction.atomic
def bulk_transfer_licenses(
    *, license_ids: list[int], to_user: User, performed_by: User, note: str = ""
) -> tuple[list[tuple[License, str]], list[dict]]:
    """Admin bulk action (e.g. handing a batch of keys to a distributor) --
    unlike create_transfer_offer/accept_transfer_offer, this reassigns
    ownership immediately with no recipient Accept step, since making an
    admin wait on N individual accepts would defeat the point of doing this
    in bulk. Still calls assign_license_owner for each one (same as a single
    accepted transfer), so one LicenseTransferLog row is written per
    license and the existing License Transfer Logs page stays accurate.

    Skips (rather than aborts the whole batch for) any id that doesn't
    exist, isn't transferable, or already belongs to to_user -- one bad row
    in a large selection shouldn't block the rest. select_for_update locks
    every row up front so a concurrent transfer of the same license can't
    race this one.

    Returns (succeeded, failures): succeeded is a list of
    (License, from_label) pairs (from_label captured before reassignment,
    for the caller's own activity-log detail line); failures is a list of
    {"license_id", "license_key", "reason"} dicts."""
    succeeded: list[tuple[License, str]] = []
    failures: list[dict] = []

    by_id = {
        lic.pk: lic
        for lic in License.objects.select_for_update().filter(pk__in=license_ids)
    }
    for license_id in license_ids:
        license_obj = by_id.get(license_id)
        if license_obj is None:
            failures.append({"license_id": license_id, "license_key": None, "reason": "not_found"})
            continue
        if license_obj.status in UNUSABLE_STATUSES:
            failures.append(
                {
                    "license_id": license_id,
                    "license_key": license_obj.license_key,
                    "reason": license_obj.status,
                }
            )
            continue
        if license_obj.owner_id == to_user.id:
            failures.append(
                {
                    "license_id": license_id,
                    "license_key": license_obj.license_key,
                    "reason": "same_owner",
                }
            )
            continue

        from_label = license_obj.owner.email if license_obj.owner_id else "Unassigned"
        assign_license_owner(
            license_obj=license_obj,
            owner=to_user,
            performed_by_email=performed_by.email,
            initiated_by=performed_by,
            note=note,
        )
        succeeded.append((license_obj, from_label))

    return succeeded, failures


@transaction.atomic
def create_transfer_offer(
    *, license_obj: License, to_user: User, created_by: User, note: str = ""
) -> LicenseTransferOffer:
    """Transferring doesn't move ownership on the spot -- it sends an
    offer the recipient has to Accept (see accept_transfer_offer) before
    License.owner actually changes. Nothing about the license itself
    changes yet; the current owner keeps using it exactly as before until
    the offer is answered. `created_by` is whoever clicked Transfer (an
    admin, or the owner themselves for self-service) -- carried through to
    the eventual LicenseTransferLog so a member's own transfer-log view
    can tell an admin-initiated transfer apart from a member-to-member
    one (see licenses.views.LicenseTransferLogListView)."""
    if license_obj.status in UNUSABLE_STATUSES:
        raise LicenseNotTransferable(license_obj.status)
    if license_obj.owner_id == to_user.id:
        raise SameOwnerTransfer
    if LicenseTransferOffer.objects.filter(
        license=license_obj, status=TransferOfferStatus.PENDING
    ).exists():
        raise TransferAlreadyPending

    return LicenseTransferOffer.objects.create(
        license=license_obj,
        from_owner=license_obj.owner,
        to_user=to_user,
        created_by=created_by,
        note=note,
    )


@transaction.atomic
def accept_transfer_offer(*, offer: LicenseTransferOffer, accepting_user: User) -> License:
    if offer.status != TransferOfferStatus.PENDING:
        raise OfferNotPending
    if offer.to_user_id != accepting_user.id:
        raise NotYourOffer
    # Status can change between the offer being sent and being accepted
    # (an admin could suspend/revoke it in the meantime) -- re-check here
    # too, not just at send time.
    if offer.license.status in UNUSABLE_STATUSES:
        raise LicenseNotTransferable(offer.license.status)

    license_obj = assign_license_owner(
        license_obj=offer.license,
        owner=offer.to_user,
        performed_by_email=accepting_user.email,
        initiated_by=offer.created_by,
        note=offer.note,
    )
    offer.status = TransferOfferStatus.ACCEPTED
    offer.responded_at = timezone.now()
    offer.save(update_fields=["status", "responded_at"])
    return license_obj


@transaction.atomic
def decline_transfer_offer(*, offer: LicenseTransferOffer, declining_user: User) -> LicenseTransferOffer:
    if offer.status != TransferOfferStatus.PENDING:
        raise OfferNotPending
    if offer.to_user_id != declining_user.id:
        raise NotYourOffer

    offer.status = TransferOfferStatus.DECLINED
    offer.responded_at = timezone.now()
    offer.save(update_fields=["status", "responded_at"])
    return offer


@transaction.atomic
def record_device_trial_seen(
    *, device_mac: str, started_at: datetime.datetime, firmware_version: str = ""
) -> datetime.datetime:
    """Registers (or corrects) this router's earliest-known trial start --
    the one server-side defense against a factory-reset-style reflash
    wiping a router's own local trial stamp (license.sh's
    license_init_trial on the firmware side) and letting it look like a
    brand-new, never-trialed device. device_mac is read from hardware
    there, so it survives any software reflash untouched, unlike the
    local UCI stamp itself.

    Returns the AUTHORITATIVE (earliest-ever-seen) started_at for this
    MAC -- on a device's very first-ever contact this is just
    `started_at` echoed straight back (nothing to compare against yet);
    on any later contact (a normal re-sync, or a reset device reporting a
    too-late "now") it's whichever of the stored value and `started_at`
    is actually earlier. Never moved later once set -- a device cannot
    use this endpoint to push its own trial-expiry further out, only to
    have an artificially-late local reset corrected back to the truth."""
    device_mac = device_mac.strip().upper()
    record, created = DeviceTrialRecord.objects.select_for_update().get_or_create(
        device_mac=device_mac, defaults={"trial_started_at": started_at}
    )
    changed = []
    if not created and started_at < record.trial_started_at:
        record.trial_started_at = started_at
        changed.append("trial_started_at")
    if firmware_version and firmware_version != record.firmware_version:
        record.firmware_version = firmware_version
        changed.append("firmware_version")
    if changed:
        record.save(update_fields=changed)
    return record.trial_started_at


# --- Router heartbeat, status report and remote "Update now" ---------------

# The router's heartbeat (firmware's heartbeat.sh) runs every 2 minutes; a
# machine that hasn't sent one for a few of those is shown as offline.
HEARTBEAT_INTERVAL = datetime.timedelta(minutes=2)
OFFLINE_AFTER = datetime.timedelta(minutes=7)
# A router that was told to update but still reports the old version this
# long afterwards didn't make it (download failed after its last heartbeat,
# flash rejected, power cut...). Download + flash + reboot takes ~5 minutes.
UPDATE_TIMEOUT = datetime.timedelta(minutes=30)


class RemoteUpdateUnavailable(Exception):
    """The machine can't be sent an update right now; str() says why."""


class UpdateAlreadySent(Exception):
    pass


def machine_online(license_obj: License, *, now: datetime.datetime | None = None) -> bool:
    if license_obj.last_heartbeat_at is None:
        return False
    return (now or timezone.now()) - license_obj.last_heartbeat_at <= OFFLINE_AFTER


def remote_update_state(license_obj: License) -> str:
    """'idle', 'requested' (waiting for the router's next heartbeat) or
    'sent' (the router has been told and is updating)."""
    if license_obj.update_requested_at is None:
        return "idle"
    return "sent" if license_obj.update_sent_at else "requested"


# Health thresholds for machine_issues: (warning, critical).
MEMORY_FREE_PCT = (20, 10)  # free RAM below this % of total
CPU_BUSY_PCT = (75, 90)
LOAD_PER_CPU = (1.5, 1.0)  # warning on its own; critical only with CPU_BUSY_PCT critical
STORAGE_USED_PCT = (85, 95)
DHCP_POOL_USED_PCT = (90, 100)
TEMPERATURE_C = (75, 85)

ISSUE_SEVERITIES = ("critical", "warning")


def _issue(code: str, severity: str, title: str, detail: str) -> dict:
    return {"code": code, "severity": severity, "title": title, "detail": detail}


def _pct(part: float, whole: float) -> float | None:
    return part * 100 / whole if whole else None


def machine_issues(license_obj: License, *, now: datetime.datetime | None = None) -> list[dict]:
    """Problems with a machine worth its owner's attention, from its last
    heartbeat, critical first. Each is {code, severity, title, detail}.
    Empty for machines that don't report (old firmware, no machine bound)
    and for fields an older firmware doesn't send. An offline machine gets
    only the offline issue: its last report no longer says how it is now."""
    if not license_obj.device_id or license_obj.last_heartbeat_at is None:
        return []
    if not machine_online(license_obj, now=now):
        return [
            _issue(
                "offline",
                "critical",
                "Offline",
                "No report for over 7 minutes: it may be powered off or without internet.",
            )
        ]

    s = license_obj.device_status or {}
    issues: list[dict] = []
    warn, crit = "warning", "critical"

    mem_free = _pct(s.get("mem_available_kb", 0), s.get("mem_total_kb", 0))
    if mem_free is not None and mem_free < MEMORY_FREE_PCT[0]:
        issues.append(
            _issue(
                "low_memory",
                crit if mem_free < MEMORY_FREE_PCT[1] else warn,
                "Low on memory",
                f"{s['mem_available_kb'] // 1024} MB free of {s['mem_total_kb'] // 1024} MB "
                f"({mem_free:.0f}%). It may slow down or drop customers; a restart frees memory.",
            )
        )
    if s.get("oom_kills"):
        n = s["oom_kills"]
        issues.append(
            _issue(
                "out_of_memory",
                warn,
                "Ran out of memory",
                f"The router ran out of memory {n} time{'s' if n != 1 else ''} since it last restarted "
                "and had to stop a program.",
            )
        )

    cpu = s.get("cpu_pct")
    load = s.get("load_1m")
    load_per_cpu = load / s.get("cpu_count", 1) if load is not None else None
    sustained = load_per_cpu is not None and load_per_cpu >= LOAD_PER_CPU[1]
    if cpu is not None and cpu >= CPU_BUSY_PCT[1] and sustained:
        issues.append(
            _issue(
                "high_cpu",
                crit,
                "High CPU usage",
                f"CPU {cpu}% busy, load {load:.2f}: customers may see slow pages.",
            )
        )
    elif (cpu is not None and cpu >= CPU_BUSY_PCT[0]) or (
        load_per_cpu is not None and load_per_cpu >= LOAD_PER_CPU[0]
    ):
        issues.append(
            _issue(
                "high_cpu",
                warn,
                "High CPU usage",
                f"CPU {cpu if cpu is not None else '?'}% busy, load {load if load is not None else 0:.2f}.",
            )
        )

    storage = _pct(s.get("storage_used_kb", 0), s.get("storage_total_kb", 0))
    if storage is not None and storage >= STORAGE_USED_PCT[0]:
        issues.append(
            _issue(
                "storage_full",
                crit if storage >= STORAGE_USED_PCT[1] else warn,
                "Storage almost full",
                f"{storage:.0f}% of the router's storage is used. Settings and records may stop saving.",
            )
        )

    temp = s.get("temp_c")
    if temp is not None and temp >= TEMPERATURE_C[0]:
        issues.append(
            _issue(
                "hot",
                crit if temp >= TEMPERATURE_C[1] else warn,
                "Running hot",
                f"{temp} °C. Give it shade and airflow.",
            )
        )

    pool = _pct(s.get("dhcp_leases", 0), s.get("dhcp_pool_size", 0))
    if pool is not None and pool >= DHCP_POOL_USED_PCT[0]:
        issues.append(
            _issue(
                "dhcp_pool_full",
                crit if pool >= DHCP_POOL_USED_PCT[1] else warn,
                "Wi-Fi address pool almost full",
                f"{s['dhcp_leases']} of {s['dhcp_pool_size']} addresses in use. New phones can't join "
                "once it's full.",
            )
        )

    if s.get("firewall_ok") is False:
        issues.append(
            _issue(
                "portal_down",
                crit,
                "Portal firewall not running",
                "Customers may not see the portal, or get internet without paying. Restart the router.",
            )
        )
    if s.get("dns_ok") is False:
        issues.append(
            _issue(
                "dns_down",
                crit,
                "DNS/DHCP service stopped",
                "New devices can't get an address and the portal won't open. Restart the router.",
            )
        )
    if s.get("portal_ok") is False and "firewall_ok" not in s and "dns_ok" not in s:
        # Older firmware: one combined flag.
        issues.append(
            _issue(
                "portal_down",
                crit,
                "Portal not working",
                "Customers may not reach the portal. Restart the router.",
            )
        )
    if s.get("guard_ok") is False:
        issues.append(
            _issue(
                "guard_down",
                warn,
                "Network protection off",
                "Customers could reach the router's management. Restart the router.",
            )
        )
    if s.get("coinslot_online") is False:
        issues.append(
            _issue(
                "coinslot_offline",
                crit,
                "Coinslot not detected",
                "Customers can't pay with coins. Check the coinslot's power, and that its shared secret "
                "matches the router's Settings.",
            )
        )
    if license_obj.update_error:
        issues.append(_issue("update_failed", warn, "Last firmware update failed", license_obj.update_error))

    issues.sort(key=lambda i: ISSUE_SEVERITIES.index(i["severity"]))
    return issues


def _clear_update_request(license_obj: License, *, error: str = "") -> None:
    license_obj.update_target_version = ""
    license_obj.update_requested_at = None
    license_obj.update_sent_at = None
    license_obj.update_error = error[:200]


_UPDATE_FIELDS = ["update_target_version", "update_requested_at", "update_sent_at", "update_error"]


@transaction.atomic
def request_firmware_update(*, license_obj: License) -> tuple[License, bool]:
    """Owner/admin pressed "Update now". Queues an update to the latest
    published router firmware; the router picks it up on its next heartbeat
    and runs its own, unchanged update path (it fetches the image from its
    fixed update URL itself -- nothing here can point it anywhere else).
    Returns (license, newly_requested)."""
    license_obj = License.objects.select_for_update().get(pk=license_obj.pk)
    if not license_obj.device_id:
        raise RemoteUpdateUnavailable("No machine is using this license.")
    if not is_license_usable(license_obj):
        raise RemoteUpdateUnavailable("This license isn't active.")
    if license_obj.last_heartbeat_at is None:
        raise RemoteUpdateUnavailable(
            "This machine's firmware can't take remote updates yet. Update it once from the router's "
            "admin page (System → Firmware Update)."
        )
    latest = latest_router_firmware_version()
    if not latest:
        raise RemoteUpdateUnavailable("No router firmware is published yet.")
    if firmware_update_available(license_obj.firmware_version, latest) is not True:
        raise RemoteUpdateUnavailable("This machine is already up to date.")
    if license_obj.update_requested_at is not None:
        return license_obj, False

    license_obj.update_target_version = latest
    license_obj.update_requested_at = timezone.now()
    license_obj.update_sent_at = None
    license_obj.update_error = ""
    license_obj.save(update_fields=_UPDATE_FIELDS)
    return license_obj, True


@transaction.atomic
def cancel_firmware_update(*, license_obj: License) -> License:
    """Withdraws a request the router hasn't picked up yet."""
    license_obj = License.objects.select_for_update().get(pk=license_obj.pk)
    if license_obj.update_sent_at is not None:
        raise UpdateAlreadySent
    _clear_update_request(license_obj)
    license_obj.save(update_fields=_UPDATE_FIELDS)
    return license_obj


class HeartbeatReply(NamedTuple):
    # The firmware version the router should update to now, "" for none.
    update_to: str
    # The machine's alias as stored here; the router takes it unless it has
    # a change of its own still to send.
    alias: str
    # The alias before this heartbeat renamed the machine (a rename on the
    # router), or None when it didn't.
    renamed_from: str | None = None
    # The heartbeat carried the router's admin password and it's stored
    # now: the router drops its own pending copy only on this.
    admin_password_saved: bool = False
    # ...and it differed from the copy on record (worth a log entry).
    admin_password_changed: bool = False
    # The same two for the ESP32 coinslot's shared secret.
    shared_secret_saved: bool = False
    shared_secret_changed: bool = False
    # Whether a readable copy is on record after this heartbeat. When it
    # isn't (never sent, or sealed under an old DJANGO_SECRET_KEY), the
    # router sends it again on its next heartbeat.
    shared_secret_on_record: bool = False


@transaction.atomic
def record_heartbeat(
    *,
    license_key: str,
    device_id: str,
    firmware_version: str = "",
    status: dict | None = None,
    update_error: str = "",
    alias: str | None = None,
    admin_password: str | None = None,
    shared_secret: str | None = None,
) -> HeartbeatReply:
    """The router's periodic heartbeat: stores its status report and
    returns what it should do - the firmware version to update to (or ""),
    and the machine alias. Authenticated like validate_license, by the
    license_key + device_id pair; never reveals which of the two didn't
    match.

    alias is sent only when it was changed on the router itself (System
    page) and not yet delivered; it replaces the alias here. Otherwise the
    router takes the alias from the reply, which is how an edit on the
    Machines page reaches it. Only the router's own pending edit overrides,
    so the two sides can't flip-flop.

    admin_password is sent only after the router's admin page password was
    changed (or reset to the default) there; a copy is kept, encrypted, for
    an owner who forgets it (reveal_router_admin_password).

    shared_secret, the ESP32 coinslot's, is sent whenever it differs from
    the copy the router last saw confirmed; it's kept encrypted the same
    way (reveal_coinslot_shared_secret).

    An update is handed out once (update_sent_at), then settled by later
    heartbeats: done when the router reports the target version, failed
    when it reports an error or is still on the old one after
    UPDATE_TIMEOUT. It's never re-sent by itself, so a router whose update
    keeps failing can't end up in a reflash loop."""
    try:
        license_obj = License.objects.select_for_update().get(license_key=license_key)
    except License.DoesNotExist:
        raise LicenseNotFound from None
    if license_obj.device_id != device_id:
        raise LicenseNotFound

    now = timezone.now()
    license_obj.last_heartbeat_at = now
    if status is not None:
        license_obj.device_status = status
    if firmware_version:
        license_obj.firmware_version = firmware_version

    command = ""
    target = license_obj.update_target_version
    if license_obj.update_requested_at is not None:
        if firmware_update_available(license_obj.firmware_version, target) is False:
            _clear_update_request(license_obj)  # updated: done
        elif update_error and license_obj.update_sent_at is not None:
            _clear_update_request(license_obj, error=update_error)
        elif license_obj.update_sent_at is None:
            if is_license_usable(license_obj):
                license_obj.update_sent_at = now
                command = target
            else:
                _clear_update_request(license_obj, error="The license stopped being active.")
        elif now - license_obj.update_sent_at > UPDATE_TIMEOUT:
            version = license_obj.firmware_version
            current = f"v{version}" if version else "the old version"
            _clear_update_request(
                license_obj,
                error=f"The router didn't finish updating to v{target}; it's still on {current}.",
            )

    renamed_from = None
    if alias is not None and alias != license_obj.alias:
        renamed_from = license_obj.alias
        license_obj.alias = alias

    password_changed = False
    if admin_password is not None:
        password_changed = unseal(license_obj.router_admin_password) != admin_password
        license_obj.router_admin_password = seal(admin_password)
        license_obj.router_admin_password_updated_at = now

    secret_changed = False
    if shared_secret is not None:
        secret_changed = unseal(license_obj.coinslot_shared_secret) != shared_secret
        license_obj.coinslot_shared_secret = seal(shared_secret)
        license_obj.coinslot_shared_secret_updated_at = now

    license_obj.save(
        update_fields=[
            "last_heartbeat_at",
            "device_status",
            "firmware_version",
            "alias",
            "router_admin_password",
            "router_admin_password_updated_at",
            "coinslot_shared_secret",
            "coinslot_shared_secret_updated_at",
            *_UPDATE_FIELDS,
        ]
    )
    return HeartbeatReply(
        update_to=command,
        alias=license_obj.alias,
        renamed_from=renamed_from,
        admin_password_saved=admin_password is not None,
        admin_password_changed=password_changed,
        shared_secret_saved=shared_secret is not None,
        shared_secret_changed=secret_changed,
        shared_secret_on_record=unseal(license_obj.coinslot_shared_secret) is not None,
    )


def reveal_router_admin_password(license_obj: License) -> str | None:
    """The router admin password on record, or None if the router hasn't
    reported one yet (or it was stored under an old secret key)."""
    return unseal(license_obj.router_admin_password)


def reveal_coinslot_shared_secret(license_obj: License) -> str | None:
    """The ESP32 coinslot shared secret on record, or None if the router
    hasn't reported one yet (or it was stored under an old secret key)."""
    return unseal(license_obj.coinslot_shared_secret)


def set_machine_alias(*, license_obj: License, alias: str) -> License:
    """The owner (or an admin) renames a machine on the Machines page. The
    router picks it up from its next heartbeat reply."""
    license_obj.alias = alias
    license_obj.save(update_fields=["alias"])
    return license_obj

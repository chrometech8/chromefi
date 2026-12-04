from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import FileExtensionValidator
from django.db import models

# One row of day-to-day flexibility traded for simplicity: a new router
# model means adding a choice here (plus one nav entry/page prop on the
# frontend), not a whole separate admin-managed "device models" table --
# right-sized for "we only have one model today, but will add more."
# 200MB -- a sysupgrade .bin or ESP32 zip needs nowhere near this, but the
# Flasher desktop app's own zipped PyInstaller build (a bundled Python
# runtime + customtkinter + Pillow + esptool.exe + its seed firmware/)
# already runs ~75MB uncompressed, so the old 64MB cap would reject it
# outright.
MAX_FIRMWARE_SIZE_BYTES = 200 * 1024 * 1024


class DeviceModel(models.TextChoices):
    COMFAST_EW71 = "comfast_ew71", "Comfast EW-71"
    # A single sysupgrade .bin for comfast_ew71 vs. 4 flash-part .bin files
    # for esp32 (bootloader/partitions/boot_app0/firmware, see the Flasher
    # app's manifest.json) -- bundled into one .zip so both fit the same
    # single-FileField model instead of needing a separate data shape.
    ESP32 = "esp32", "ESP32 Coinslot"
    # The ChromeFi Flasher desktop app itself (chromefi-firmware's own
    # flasher/ -- same repo, same release-workflow pattern as esp32/
    # openwrt), zipped. Not firmware at all, but reuses this exact same
    # model/upload/ingest/Downloads-page machinery rather than building a
    # second one for what's still "a build artifact a customer downloads."
    FLASHER = "flasher", "ChromeFi Flasher"
    # COMFAST's own stock firmware (dumped from a factory-fresh Puya unit),
    # used only by the Flasher's return-to-stock tool. Only admins and
    # technicians (accounts.models.STOCK_FIRMWARE_ROLES) see it; never
    # served by the router-facing /latest/. The Flasher gets it through
    # downloads.views.StockFirmwareView, which also needs the router's
    # license to be active (downloads.services.authorize_stock_firmware).
    COMFAST_EW71_STOCK = "comfast_ew71_stock", "Comfast EW-71 Stock"


# Device models only STOCK_FIRMWARE_ROLES (admin, technician) may see.
RESTRICTED_DEVICE_MODELS = frozenset({DeviceModel.COMFAST_EW71_STOCK})


def validate_firmware_size(file) -> None:
    if file.size > MAX_FIRMWARE_SIZE_BYTES:
        raise ValidationError(f"File is too large (max {MAX_FIRMWARE_SIZE_BYTES // (1024 * 1024)}MB).")


def firmware_upload_path(instance: "FirmwareImage", filename: str) -> str:
    # Storage-backend-agnostic relative path (works the same under the
    # local FileSystemStorage dev uses and the S3Storage production uses --
    # see config.settings.STORAGES). Namespaced by device model so
    # multiple models' images never collide in the same bucket/folder.
    return f"firmware/{instance.device_model}/{filename}"


class FirmwareImage(models.Model):
    """A single uploaded .bin (or similar) firmware file for one router
    model. `file` goes through whichever storage backend STORAGES["default"]
    names -- local disk in dev, an S3 bucket in production -- without this
    model or any view needing to know which one is active; Django's
    Storage API is the abstraction (see config.settings.STORAGE_BACKEND).
    Nothing here, or anywhere else in this project, should ever write to a
    hardcoded local path for an upload -- that's the whole point of going
    through a FileField/Storage instead of saving to BASE_DIR by hand."""

    device_model = models.CharField(max_length=32, choices=DeviceModel.choices)
    version = models.CharField(
        max_length=50, blank=True, help_text="Optional label, e.g. a build date or version string."
    )
    file = models.FileField(
        upload_to=firmware_upload_path,
        max_length=500,
        validators=[
            FileExtensionValidator(allowed_extensions=["bin", "zip"]),
            validate_firmware_size,
        ],
    )
    original_filename = models.CharField(max_length=255, blank=True)
    file_size = models.PositiveBigIntegerField(default=0)
    # Release notes -- free-form, can run to several paragraphs, so a
    # TextField rather than the short CharField this started as.
    notes = models.TextField(blank=True)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    uploaded_at = models.DateTimeField(auto_now_add=True)
    # Lets an admin retire an old build without losing the audit trail --
    # the member-facing Downloads list only ever shows is_active=True rows.
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("-uploaded_at",)

    def __str__(self) -> str:
        return f"{self.get_device_model_display()} {self.version or self.original_filename}".strip()

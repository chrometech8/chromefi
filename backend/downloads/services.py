from django.db import transaction

from accounts.models import User
from downloads.models import DeviceModel, FirmwareImage
from licenses.models import License, LicenseStatus
from licenses.services import is_license_usable, release_license_device


class StockFirmwareRefused(Exception):
    """The router named in a return-to-stock request may not have the stock
    image. `reason` is a short code the Flasher shows the technician."""

    def __init__(self, reason: str, license_status: str = ""):
        self.reason = reason
        self.license_status = license_status
        super().__init__(reason)


class StockFirmwareUnavailable(Exception):
    pass


def upload_firmware_image(
    *,
    device_model: str,
    file,
    version: str = "",
    notes: str = "",
    uploaded_by: User | None = None,
) -> FirmwareImage:
    """Model field validators (file extension, size) only run via
    full_clean(), which a DRF view never calls automatically the way a
    ModelForm would -- so this does it explicitly and lets ValidationError
    propagate for the view to turn into a 400."""
    image = FirmwareImage(
        device_model=device_model,
        version=version,
        notes=notes,
        uploaded_by=uploaded_by,
        original_filename=file.name,
        file_size=file.size,
    )
    image.file = file
    image.full_clean()
    image.save()
    _retain_only_latest(device_model=device_model, keep=image)
    return image


def _retain_only_latest(*, device_model: str, keep: FirmwareImage) -> None:
    """Only one build per device model is ever worth keeping on disk/S3 --
    older ones are superseded the moment a new one lands, whether from a
    manual admin upload or the firmware CI's own ingest. Runs after the
    new row is saved so `keep` (already the newest by uploaded_at) is
    simply excluded, rather than re-deriving "latest" by querying again."""
    older = FirmwareImage.objects.filter(device_model=device_model).exclude(pk=keep.pk)
    for image in older:
        delete_firmware_image(image=image)


def set_firmware_image_fields(*, image: FirmwareImage, **fields) -> FirmwareImage:
    for field, value in fields.items():
        setattr(image, field, value)
    image.save(update_fields=list(fields.keys()))
    return image


def delete_firmware_image(*, image: FirmwareImage) -> None:
    # Removes the underlying object from storage (local disk or S3) before
    # the row goes -- otherwise an upload just silently orphans a file
    # nothing ever points to again, in either backend.
    image.file.delete(save=False)
    image.delete()


def authorize_stock_firmware(*, license_key: str, device_id: str) -> tuple[FirmwareImage, License]:
    """The return-to-stock guard: only a machine whose license is activated
    on it (the key is bound to this device_id) and still active gets the
    stock image. A trial machine has no license at all, and a suspended,
    revoked or expired one is refused, so the Flasher's tool can't be used
    to turn just any router back into a plain COMFAST.

    Read-only on purpose: unlike licenses.services.validate_license (the
    router's own check-in) this doesn't stamp last_validated_at or flip a
    lapsed key to EXPIRED. is_license_usable() still treats a key past its
    expires_at as unusable, so the answer is the same."""
    license_obj = License.objects.filter(license_key=license_key).first()
    if license_obj is None or not device_id or license_obj.device_id != device_id:
        raise StockFirmwareRefused("not_found")
    if license_obj.status != LicenseStatus.ACTIVE or not is_license_usable(license_obj):
        status = LicenseStatus.EXPIRED if license_obj.status == LicenseStatus.ACTIVE else license_obj.status
        raise StockFirmwareRefused("not_active", license_status=status)

    image = (
        FirmwareImage.objects.filter(device_model=DeviceModel.COMFAST_EW71_STOCK, is_active=True)
        .order_by("-uploaded_at")
        .first()
    )
    if image is None:
        raise StockFirmwareUnavailable
    return image, license_obj


@transaction.atomic
def release_license_for_stock(*, license_key: str, device_id: str) -> License:
    """Frees the license of a router that is being returned to stock, so
    the key can be activated on another machine. The Flasher calls this
    after the image is uploaded and tested on the router and right before
    it starts the flash, while the PC still reaches Manager: once stock is
    running, the router is no longer ChromeFi and the key is of no use to
    it. Only the exact license_key + device_id pair the stock image was
    issued for can be released this way."""
    license_obj = License.objects.select_for_update().filter(license_key=license_key).first()
    if license_obj is None or not device_id or license_obj.device_id != device_id:
        raise StockFirmwareRefused("not_found")
    return release_license_device(license_obj=license_obj)

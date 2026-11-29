from accounts.models import User
from downloads.models import FirmwareImage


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

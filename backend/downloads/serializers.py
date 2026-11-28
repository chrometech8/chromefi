from rest_framework import serializers

from downloads.models import DeviceModel, FirmwareImage


def build_file_url(request, file_field) -> str:
    """FileField.url is already a full URL under S3 (and possibly
    pre-signed, see config.settings.STORAGES) but only an absolute PATH
    under local FileSystemStorage -- the frontend runs on a different
    origin/port than this API, so a bare path wouldn't resolve there."""
    url = file_field.url
    if url.startswith("http://") or url.startswith("https://"):
        return url
    return request.build_absolute_uri(url)


def serialize_firmware_image(image: FirmwareImage, request) -> dict:
    return {
        "id": image.id,
        "deviceModel": image.device_model,
        "version": image.version,
        "originalFilename": image.original_filename,
        "fileSize": image.file_size,
        "notes": image.notes,
        "isActive": image.is_active,
        "uploadedByEmail": image.uploaded_by.email if image.uploaded_by_id else None,
        "uploadedAt": image.uploaded_at.isoformat(),
        "url": build_file_url(request, image.file),
    }


class FirmwareImageUploadSerializer(serializers.Serializer):
    device_model = serializers.ChoiceField(choices=DeviceModel.choices)
    version = serializers.CharField(max_length=50, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=255, required=False, allow_blank=True)
    file = serializers.FileField()


class FirmwareImagePatchSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=False)
    version = serializers.CharField(max_length=50, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=255, required=False, allow_blank=True)

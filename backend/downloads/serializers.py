from django.urls import reverse
from rest_framework import serializers

from downloads.models import DeviceModel, FirmwareImage


def build_file_url(request, image: FirmwareImage) -> str:
    """Always this app's own domain, proxied through
    downloads.views.FirmwareImageFileView -- never FileField.url directly.
    Under S3 that would be a pre-signed URL exposing this AWS account's
    bucket name/account ID and an access-key ID in the querystring to
    whoever downloads a firmware image or inspects a router's own
    OTA-update traffic, which isn't this app's business to hand out."""
    path = reverse("firmware-image-file", args=[image.pk])
    return request.build_absolute_uri(path)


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
        "url": build_file_url(request, image),
    }


class FirmwareImageUploadSerializer(serializers.Serializer):
    device_model = serializers.ChoiceField(choices=DeviceModel.choices)
    version = serializers.CharField(max_length=50, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=20000, required=False, allow_blank=True)
    file = serializers.FileField()


class FirmwareImagePatchSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=False)
    version = serializers.CharField(max_length=50, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=20000, required=False, allow_blank=True)


class StockFirmwareRequestSerializer(serializers.Serializer):
    license_key = serializers.CharField(max_length=64)
    device_id = serializers.CharField(max_length=255)

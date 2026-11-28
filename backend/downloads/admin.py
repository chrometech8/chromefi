from django.contrib import admin

from downloads.models import FirmwareImage


@admin.register(FirmwareImage)
class FirmwareImageAdmin(admin.ModelAdmin):
    list_display = (
        "device_model", "version", "original_filename", "file_size",
        "is_active", "uploaded_by", "uploaded_at",
    )
    list_filter = ("device_model", "is_active")
    search_fields = ("version", "original_filename", "notes")
    readonly_fields = ("original_filename", "file_size", "uploaded_by", "uploaded_at")

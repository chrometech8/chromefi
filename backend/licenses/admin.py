from django.contrib import admin

from licenses.models import License, LicenseOffer, LicenseTransferLog, LicenseTransferOffer


@admin.register(License)
class LicenseAdmin(admin.ModelAdmin):
    list_display = ("license_key", "owner", "device_id", "status", "plan", "expires_at", "last_validated_at")
    list_filter = ("status",)
    search_fields = ("owner__email", "device_id", "license_key")
    readonly_fields = ("license_key", "issued_at", "last_validated_at")


@admin.register(LicenseOffer)
class LicenseOfferAdmin(admin.ModelAdmin):
    list_display = ("name", "price_php", "duration_days", "is_active")
    list_filter = ("is_active",)
    search_fields = ("name",)


@admin.register(LicenseTransferOffer)
class LicenseTransferOfferAdmin(admin.ModelAdmin):
    list_display = ("license", "from_owner", "to_user", "created_by", "status", "created_at", "responded_at")
    list_filter = ("status",)
    search_fields = ("from_owner__email", "to_user__email", "created_by__email", "license__license_key")
    readonly_fields = ("license", "from_owner", "to_user", "created_by", "note", "created_at", "responded_at")

    def has_add_permission(self, request):
        return False


@admin.register(LicenseTransferLog)
class LicenseTransferLogAdmin(admin.ModelAdmin):
    list_display = ("license", "from_owner", "to_owner", "initiated_by", "performed_by_email", "created_at")
    search_fields = ("from_owner__email", "to_owner__email", "initiated_by__email", "performed_by_email")
    readonly_fields = (
        "license", "from_owner", "to_owner", "initiated_by", "performed_by_email", "note", "created_at",
    )

    def has_add_permission(self, request):
        return False

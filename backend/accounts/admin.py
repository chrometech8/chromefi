from django.contrib import admin

from accounts.models import SentEmail, User


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ("email", "name", "role", "is_active", "has_set_password")
    list_filter = ("role", "is_active")
    search_fields = ("email", "name")
    readonly_fields = ("last_login",)

    @admin.display(boolean=True, description="Has set a password")
    def has_set_password(self, obj: User) -> bool:
        return obj.has_usable_password()


@admin.register(SentEmail)
class SentEmailAdmin(admin.ModelAdmin):
    list_display = ("created_at", "category", "recipient_email", "status")
    list_filter = ("category", "status")
    search_fields = ("recipient_email", "subject")
    readonly_fields = (
        "category", "subject", "recipient_email", "from_email", "preview",
        "status", "error_message", "created_at",
    )

    def has_add_permission(self, request):
        return False

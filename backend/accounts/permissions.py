from rest_framework import permissions

from accounts.models import STOCK_FIRMWARE_ROLES, Role


class IsAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.role == Role.ADMIN


class IsAdminOrTechnician(permissions.BasePermission):
    """The return-to-stock tool and the stock image behind it."""

    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.role in STOCK_FIRMWARE_ROLES

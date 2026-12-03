from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from accounts.views import (
    LoginView,
    LogoutView,
    MemberDetailView,
    MemberDistributorView,
    MemberImpersonateView,
    MemberLicenseStatsView,
    MemberListCreateView,
    MemberStatusView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    SessionView,
    SignupView,
    StopImpersonatingView,
    UserSearchView,
)


@api_view(["GET"])
def health(request):
    return Response({"status": "ok"})


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health),
    path("api/auth/session/", SessionView.as_view()),
    path("api/auth/signup/", SignupView.as_view()),
    path("api/auth/login/", LoginView.as_view()),
    path("api/auth/logout/", LogoutView.as_view()),
    path("api/auth/password-reset/request/", PasswordResetRequestView.as_view()),
    path("api/auth/password-reset/confirm/", PasswordResetConfirmView.as_view()),
    path("api/auth/stop-impersonating/", StopImpersonatingView.as_view()),
    path("api/members/", MemberListCreateView.as_view()),
    path("api/members/<int:pk>/", MemberDetailView.as_view()),
    path("api/members/<int:pk>/status/", MemberStatusView.as_view()),
    path("api/members/<int:pk>/distributor/", MemberDistributorView.as_view()),
    path("api/members/<int:pk>/license-stats/", MemberLicenseStatsView.as_view()),
    path("api/members/<int:pk>/impersonate/", MemberImpersonateView.as_view()),
    path("api/accounts/search/", UserSearchView.as_view()),
    path("api/licenses/", include("licenses.urls")),
    path("api/downloads/", include("downloads.urls")),
    path("api/alerts/", include("alerts.urls")),
    path("api/payments/", include("payments.urls")),
    path("api/tv/", include("tv.urls")),
]

# Local-disk media (dev's STORAGE_BACKEND, see config.settings) needs
# Django itself to serve it; production's S3 backend serves files
# directly from the bucket; this is a no-op there (MEDIA_ROOT is unset).
if settings.DEBUG and settings.STORAGE_BACKEND == "local":
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

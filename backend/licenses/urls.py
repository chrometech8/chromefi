from django.urls import path

from licenses.views import (
    AcceptTransferOfferView,
    AdminActiveMachinesView,
    AdminTrialMachinesView,
    DeclineTransferOfferView,
    DeviceTrialSeenView,
    LicenseActivateView,
    LicenseDetailView,
    LicenseListCreateView,
    LicenseOfferDetailView,
    LicenseOfferListCreateView,
    LicenseRevokeDeviceView,
    LicenseTransferLogListView,
    LicenseTransferView,
    LicenseValidateView,
    MyLicensesView,
    MyTransferOffersView,
)

urlpatterns = [
    path("", LicenseListCreateView.as_view()),
    path("mine/", MyLicensesView.as_view()),
    path("validate/", LicenseValidateView.as_view()),
    path("activate/", LicenseActivateView.as_view()),
    path("trial-seen/", DeviceTrialSeenView.as_view()),
    path("machines/active/", AdminActiveMachinesView.as_view()),
    path("machines/trial/", AdminTrialMachinesView.as_view()),
    path("offers/", LicenseOfferListCreateView.as_view()),
    path("offers/<int:pk>/", LicenseOfferDetailView.as_view()),
    path("transfer-logs/", LicenseTransferLogListView.as_view()),
    path("transfer-offers/mine/", MyTransferOffersView.as_view()),
    path("transfer-offers/<int:pk>/accept/", AcceptTransferOfferView.as_view()),
    path("transfer-offers/<int:pk>/decline/", DeclineTransferOfferView.as_view()),
    path("<int:pk>/", LicenseDetailView.as_view()),
    path("<int:pk>/transfer/", LicenseTransferView.as_view()),
    path("<int:pk>/revoke/", LicenseRevokeDeviceView.as_view()),
]

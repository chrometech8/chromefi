from django.urls import path

from downloads.views import (
    AvailableFirmwareImagesView,
    FirmwareImageDetailView,
    FirmwareImageFileView,
    FirmwareImageListCreateView,
    FirmwareIngestView,
    LatestFirmwareImageView,
    StockFirmwareReleaseView,
    StockFirmwareView,
)

urlpatterns = [
    path("", AvailableFirmwareImagesView.as_view()),
    path("images/", FirmwareImageListCreateView.as_view()),
    path("images/<int:pk>/", FirmwareImageDetailView.as_view()),
    path("images/<int:pk>/file/", FirmwareImageFileView.as_view(), name="firmware-image-file"),
    path("ingest/", FirmwareIngestView.as_view()),
    path("latest/", LatestFirmwareImageView.as_view()),
    path("stock/", StockFirmwareView.as_view()),
    path("stock/release/", StockFirmwareReleaseView.as_view()),
]

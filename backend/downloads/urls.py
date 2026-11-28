from django.urls import path

from downloads.views import AvailableFirmwareImagesView, FirmwareImageDetailView, FirmwareImageListCreateView

urlpatterns = [
    path("", AvailableFirmwareImagesView.as_view()),
    path("images/", FirmwareImageListCreateView.as_view()),
    path("images/<int:pk>/", FirmwareImageDetailView.as_view()),
]

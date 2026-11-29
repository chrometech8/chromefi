from django.urls import path

from alerts.views import AlertRecipientDetailView, AlertRecipientListCreateView

urlpatterns = [
    path("recipients/", AlertRecipientListCreateView.as_view()),
    path("recipients/<int:pk>/", AlertRecipientDetailView.as_view()),
]

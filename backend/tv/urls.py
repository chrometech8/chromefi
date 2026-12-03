from django.urls import path

from tv.views import TvChannelsView, TvCountriesView

urlpatterns = [
    path("countries/", TvCountriesView.as_view()),
    path("channels/", TvChannelsView.as_view()),
]

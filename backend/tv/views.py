from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from tv.services import (
    DEFAULT_COUNTRY,
    TvSourceUnavailable,
    UnknownCountry,
    list_channels,
    list_countries,
    normalize_country,
)

UNAVAILABLE = {"detail": "The channel list can't be reached right now. Try again in a few minutes."}


class TvCountriesView(APIView):
    """Countries iptv-org has channel lists for (plus International), for
    the Live TV page's country picker."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        try:
            countries = list_countries()
        except TvSourceUnavailable:
            return Response(UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response({"default": DEFAULT_COUNTRY, "countries": countries})


class TvChannelsView(APIView):
    """Playable channels for one country: ?country=PH (default PH)."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        try:
            country = normalize_country(request.query_params.get("country", DEFAULT_COUNTRY))
            channels = list_channels(country)
        except UnknownCountry:
            return Response({"detail": "Unknown country."}, status=status.HTTP_400_BAD_REQUEST)
        except TvSourceUnavailable:
            return Response(UNAVAILABLE, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response({"country": country, "channels": channels})

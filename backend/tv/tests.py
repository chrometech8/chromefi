import json
import urllib.error
from unittest import mock

from django.core.cache import cache
from django.test import TestCase

from accounts.models import Role, User
from tv import services
from tv.services import parse_playlist

PLAYLIST = """#EXTM3U
#EXTINF:-1 tvg-id="NewsOne.ph@HD" tvg-logo="https://i.imgur.com/a.png" group-title="News",News One (1080p)
https://cdn.example.com/news/hd.m3u8
#EXTINF:-1 tvg-id="NewsOne.ph@HD" tvg-logo="https://i.imgur.com/a.png" group-title="News",News One (720p)
https://backup.example.com/news/sd.m3u8
#EXTINF:-1 tvg-id="Sports.ph" tvg-logo="http://insecure.example.com/l.png" group-title="Sports;Entertainment",Sports Plus (720p) [Geo-blocked] [Not 24/7]
https://cdn.example.com/sports.m3u8
#EXTINF:-1 tvg-id="Plain.ph" group-title="General",Plain HTTP
http://10.1.2.3/live.m3u8
#EXTINF:-1 tvg-id="Headers.ph" group-title="General",Needs Headers
#EXTVLCOPT:http-referrer=https://example.com/
https://cdn.example.com/headers.m3u8
#EXTINF:-1 group-title="Undefined",No Id Channel
https://cdn.example.com/noid.m3u8
"""  # noqa: E501 -- real M3U lines are long

COUNTRIES = [
    {"name": "Philippines", "code": "PH", "flag": "🇵🇭"},
    {"name": "Japan", "code": "JP", "flag": "🇯🇵"},
]


class ParsePlaylistTests(TestCase):
    def setUp(self):
        self.channels = {c["name"]: c for c in parse_playlist(PLAYLIST)}

    def test_keeps_only_browser_playable_streams(self):
        self.assertEqual(sorted(self.channels), ["News One", "No Id Channel", "Sports Plus"])

    def test_groups_streams_of_one_channel_for_fallback(self):
        news = self.channels["News One"]
        self.assertEqual(
            news["streams"], ["https://cdn.example.com/news/hd.m3u8", "https://backup.example.com/news/sd.m3u8"]
        )
        self.assertEqual(news["quality"], "1080p")
        self.assertEqual(news["categories"], ["News"])

    def test_reads_tags_categories_and_drops_insecure_logo(self):
        sports = self.channels["Sports Plus"]
        self.assertTrue(sports["geoBlocked"])
        self.assertTrue(sports["notAlwaysOn"])
        self.assertEqual(sports["categories"], ["Sports", "Entertainment"])
        self.assertEqual(sports["logo"], "")

    def test_undefined_category_becomes_general(self):
        self.assertEqual(self.channels["No Id Channel"]["categories"], ["General"])


def fake_fetch(playlists: dict[str, str]):
    def fetch(url: str) -> bytes:
        if url == services.COUNTRIES_URL:
            return json.dumps(COUNTRIES).encode()
        for code, text in playlists.items():
            if url.endswith(f"/{code}.m3u"):
                return text.encode()
        raise urllib.error.HTTPError(url, 404, "Not Found", None, None)

    return fetch


class TvEndpointTests(TestCase):
    def setUp(self):
        cache.clear()
        self.member = User.objects.create_user(email="m@example.com", password="x", role=Role.MEMBER)
        self.client.force_login(self.member)

    def test_requires_sign_in(self):
        self.client.logout()
        self.assertEqual(self.client.get("/api/tv/channels/").status_code, 401)

    def test_countries_include_international_first(self):
        with mock.patch.object(services, "_fetch", fake_fetch({})):
            body = self.client.get("/api/tv/countries/").json()
        self.assertEqual(body["default"], "PH")
        self.assertEqual([c["code"] for c in body["countries"]], ["INT", "JP", "PH"])

    def test_channels_for_a_country(self):
        with mock.patch.object(services, "_fetch", fake_fetch({"ph": PLAYLIST})):
            body = self.client.get("/api/tv/channels/?country=ph").json()
        self.assertEqual(body["country"], "PH")
        self.assertEqual(len(body["channels"]), 3)

    def test_unknown_or_malformed_country_is_rejected(self):
        with mock.patch.object(services, "_fetch", fake_fetch({})):
            self.assertEqual(self.client.get("/api/tv/channels/?country=ZZ").status_code, 400)
            self.assertEqual(self.client.get("/api/tv/channels/?country=../x").status_code, 400)

    def test_country_without_playlist_is_empty(self):
        with mock.patch.object(services, "_fetch", fake_fetch({})):
            body = self.client.get("/api/tv/channels/?country=JP").json()
        self.assertEqual(body["channels"], [])

    def test_serves_stale_list_when_source_is_down(self):
        with mock.patch.object(services, "_fetch", fake_fetch({"ph": PLAYLIST})):
            self.client.get("/api/tv/channels/?country=PH")
        cache.delete("tv:channels:v1:PH")  # fresh copy expired
        down = mock.Mock(side_effect=urllib.error.URLError("down"))
        with mock.patch.object(services, "_fetch", down):
            response = self.client.get("/api/tv/channels/?country=PH")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["channels"]), 3)

    def test_unavailable_with_nothing_cached(self):
        down = mock.Mock(side_effect=urllib.error.URLError("down"))
        with mock.patch.object(services, "_fetch", down):
            self.assertEqual(self.client.get("/api/tv/countries/").status_code, 503)

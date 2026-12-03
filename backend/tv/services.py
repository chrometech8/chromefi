"""Live TV: free, publicly available channels listed by the iptv-org project
(https://github.com/iptv-org/iptv), one country playlist at a time.

ChromeFi Manager only lists channels. The video itself streams straight
from each broadcaster to the viewer's browser and never passes through
this server. Lists are fetched on demand, filtered to what a browser on
an HTTPS page can actually play, and cached: fresh for CACHE_SECONDS, with
a longer-lived copy served if iptv-org can't be reached.
"""

import json
import re
import urllib.error
import urllib.request

from django.core.cache import cache

PLAYLIST_URL = "https://iptv-org.github.io/iptv/countries/{code}.m3u"
COUNTRIES_URL = "https://iptv-org.github.io/api/countries.json"
USER_AGENT = "ChromeFi-Manager/1.0 (+live-tv)"

CACHE_SECONDS = 6 * 60 * 60
STALE_SECONDS = 7 * 24 * 60 * 60
FETCH_TIMEOUT_SECONDS = 15
MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024

DEFAULT_COUNTRY = "PH"
# iptv-org's own playlist of channels made for an international audience.
INTERNATIONAL = {"code": "INT", "name": "International", "flag": "🌐"}

_COUNTRY_CODE_RE = re.compile(r"^[A-Z]{2}$|^INT$")
_EXTINF_RE = re.compile(r'^#EXTINF:-?\d+(?P<attrs>(?:\s+[\w-]+="[^"]*")*)\s*,(?P<title>.*)$')
_ATTR_RE = re.compile(r'([\w-]+)="([^"]*)"')
_QUALITY_RE = re.compile(r"\s*\((\d{3,4}[pi])\)")
_TAG_RE = re.compile(r"\s*\[([^\]]+)\]")


class TvSourceUnavailable(Exception):
    """iptv-org couldn't be reached and nothing is cached to fall back on."""


class UnknownCountry(Exception):
    pass


def _fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    # Only ever PLAYLIST_URL / COUNTRIES_URL (fixed https host, validated code).
    with urllib.request.urlopen(request, timeout=FETCH_TIMEOUT_SECONDS) as response:
        data = response.read(MAX_DOWNLOAD_BYTES + 1)
    if len(data) > MAX_DOWNLOAD_BYTES:
        raise ValueError("playlist too large")
    return data


def _cached(key: str, load):
    """Fresh copy if cached, else load() and cache it; if load() fails, the
    stale copy; if there's none, TvSourceUnavailable."""
    fresh = cache.get(key)
    if fresh is not None:
        return fresh
    try:
        value = load()
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        stale = cache.get(f"{key}:stale")
        if stale is not None:
            return stale
        raise TvSourceUnavailable from exc
    cache.set(key, value, CACHE_SECONDS)
    cache.set(f"{key}:stale", value, STALE_SECONDS)
    return value


def _load_countries() -> list[dict]:
    rows = json.loads(_fetch(COUNTRIES_URL))
    countries = [
        {"code": row["code"].upper(), "name": row["name"], "flag": row.get("flag", "")}
        for row in rows
        if isinstance(row, dict) and _COUNTRY_CODE_RE.match(str(row.get("code", "")).upper())
    ]
    countries.sort(key=lambda c: c["name"])
    return [INTERNATIONAL, *countries]


def list_countries() -> list[dict]:
    return _cached("tv:countries:v1", _load_countries)


def normalize_country(code: str) -> str:
    """Upper-cased, validated country code; UnknownCountry if it isn't one
    iptv-org lists (so this never fetches an arbitrary URL)."""
    code = (code or DEFAULT_COUNTRY).strip().upper()
    if not _COUNTRY_CODE_RE.match(code):
        raise UnknownCountry
    try:
        known = {c["code"] for c in list_countries()}
    except TvSourceUnavailable:
        known = None  # can't check right now; the regex already bounds it
    if known is not None and code not in known:
        raise UnknownCountry
    return code


def _https_or_blank(url: str) -> str:
    return url if url.startswith("https://") else ""


def parse_playlist(text: str) -> list[dict]:
    """M3U -> channels a browser can play from an HTTPS page.

    Dropped: plain-http streams (blocked as mixed content) and streams that
    need custom request headers (#EXTVLCOPT / #KODIPROP lines: a browser
    can't send them). Streams of the same channel are grouped, so the
    player can fall back to another one when the first is down."""
    channels: dict[str, dict] = {}
    pending: dict | None = None
    needs_headers = False
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#EXTINF"):
            match = _EXTINF_RE.match(line)
            pending = None
            needs_headers = False
            if not match:
                continue
            attrs = dict(_ATTR_RE.findall(match.group("attrs")))
            pending = {"attrs": attrs, "title": match.group("title").strip()}
            continue
        if line.startswith(("#EXTVLCOPT", "#KODIPROP")):
            needs_headers = True
            continue
        if line.startswith("#"):
            continue
        # A stream URL line.
        if pending is None:
            continue
        entry, pending = pending, None
        if needs_headers or not line.startswith("https://"):
            continue
        title = entry["title"]
        tags = [t.strip() for t in _TAG_RE.findall(title)]
        quality_match = _QUALITY_RE.search(title)
        name = _TAG_RE.sub("", _QUALITY_RE.sub("", title)).strip()
        if not name:
            continue
        attrs = entry["attrs"]
        key = attrs.get("tvg-id") or name.lower()
        group = attrs.get("group-title", "")
        categories = [c for c in (part.strip() for part in group.split(";")) if c and c != "Undefined"]
        channel = channels.get(key)
        if channel is None:
            channel = channels[key] = {
                "id": key,
                "name": name,
                "logo": _https_or_blank(attrs.get("tvg-logo", "")),
                "categories": categories or ["General"],
                "quality": quality_match.group(1) if quality_match else "",
                "geoBlocked": "Geo-blocked" in tags,
                "notAlwaysOn": "Not 24/7" in tags,
                "streams": [],
            }
        if line not in channel["streams"]:
            channel["streams"].append(line)
    return sorted(channels.values(), key=lambda c: c["name"].lower())


def list_channels(country: str) -> list[dict]:
    code = normalize_country(country)

    def load() -> list[dict]:
        try:
            data = _fetch(PLAYLIST_URL.format(code=code.lower()))
        except urllib.error.HTTPError as exc:
            if exc.code == 404:  # iptv-org has no playlist for this country
                return []
            raise
        return parse_playlist(data.decode("utf-8", errors="replace"))

    return _cached(f"tv:channels:v1:{code}", load)

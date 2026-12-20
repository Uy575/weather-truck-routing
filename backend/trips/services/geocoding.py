"""Place search (autocomplete) through Photon, a keyless OpenStreetMap geocoder."""

from __future__ import annotations

import logging

import requests
from django.core.cache import cache

from .errors import UpstreamError

logger = logging.getLogger(__name__)

CACHE_SECONDS = 24 * 3600


class PhotonClient:
    def __init__(
        self,
        url: str,
        *,
        timeout: float = 10,
        user_agent: str = "weather-truck-routing",
        session: requests.Session | None = None,
    ) -> None:
        self._url = url
        self._timeout = timeout
        self._session = session or requests.Session()
        self._session.headers.update({"User-Agent": user_agent})

    def search(self, query: str, limit: int = 6) -> list[dict]:
        query = " ".join(query.split())
        cache_key = f"geo:{limit}:{query.lower()}"
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

        try:
            response = self._session.get(
                self._url, params={"q": query, "limit": limit, "lang": "en"}, timeout=self._timeout
            )
            response.raise_for_status()
            features = response.json().get("features", [])
        except (requests.RequestException, ValueError) as error:
            logger.warning("Photon request failed: %s", error)
            raise UpstreamError("geocoding", "Place search is unavailable right now.") from error

        places = []
        seen = set()
        for feature in features:
            lon, lat = feature["geometry"]["coordinates"]
            label = _label(feature.get("properties", {}))
            if label and label not in seen:
                seen.add(label)
                places.append({"label": label, "lat": lat, "lon": lon})
        cache.set(cache_key, places, CACHE_SECONDS)
        return places


def _label(properties: dict) -> str:
    street = " ".join(
        part for part in (properties.get("housenumber"), properties.get("street")) if part
    )
    parts = [
        properties.get("name"),
        street,
        properties.get("city"),
        properties.get("state"),
        properties.get("country"),
    ]
    unique: list[str] = []
    for part in parts:
        if part and part not in unique:
            unique.append(part)
    return ", ".join(unique)

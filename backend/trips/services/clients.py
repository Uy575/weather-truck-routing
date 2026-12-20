"""Builds the third-party clients from settings. Views import from here so tests
can swap any client with a fake in one place."""

from __future__ import annotations

from django.conf import settings

from .geocoding import PhotonClient
from .routing import OsrmClient
from .weather import OpenMeteoClient


def router() -> OsrmClient:
    return OsrmClient(
        settings.OSRM_BASE_URL,
        duration_factor=settings.TRUCK_DURATION_FACTOR,
        timeout=settings.UPSTREAM_TIMEOUT_SECONDS,
        cache_seconds=settings.ROUTE_CACHE_SECONDS,
        user_agent=settings.HTTP_USER_AGENT,
    )


def weather() -> OpenMeteoClient:
    return OpenMeteoClient(
        settings.OPEN_METEO_URL,
        timeout=settings.UPSTREAM_TIMEOUT_SECONDS,
        cache_seconds=settings.WEATHER_CACHE_SECONDS,
        user_agent=settings.HTTP_USER_AGENT,
    )


def geocoder() -> PhotonClient:
    return PhotonClient(settings.PHOTON_URL, user_agent=settings.HTTP_USER_AGENT)

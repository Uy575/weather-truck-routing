"""Hourly forecasts from Open-Meteo.

Units are requested as mph and inches so values compare directly with the
brief's thresholds. Open-Meteo reports precipitation as the total over the
hour ENDING at each timestamp, which is already an inches-per-hour rate, and
wind as the value AT the timestamp.
"""

from __future__ import annotations

import logging
import math
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import requests
from django.core.cache import cache

from ..domain.geo import Coord
from .errors import UpstreamError

logger = logging.getLogger(__name__)

GRID_STEP_DEGREES = 0.05  # ~3.5 miles: finer than this the forecast models do not resolve
BATCH_SIZE = 100  # locations per request
MAX_FORECAST_DAYS = 15
HOURLY_FIELDS = "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall"

GridKey = tuple[float, float]  # (lat, lon) snapped to the grid


def grid_key(coord: Coord) -> GridKey:
    """Snap a (lon, lat) point to the weather grid so nearby points share a forecast."""
    lon, lat = coord
    return (
        round(round(lat / GRID_STEP_DEGREES) * GRID_STEP_DEGREES, 2),
        round(round(lon / GRID_STEP_DEGREES) * GRID_STEP_DEGREES, 2),
    )


@dataclass(frozen=True)
class WeatherSample:
    wind_mph: float
    gust_mph: float | None
    rain_in_per_hr: float
    snow_in_per_hr: float


@dataclass(frozen=True)
class HourlySeries:
    start: datetime  # UTC, on the hour; index i is start + i hours
    wind_mph: list[float | None]
    gust_mph: list[float | None]
    rain_in: list[float | None]  # liquid precipitation: rain + showers
    snow_in: list[float | None]

    def sample(self, when: datetime) -> WeatherSample | None:
        """Forecast at `when`, or None when it lies outside the forecast."""
        hours = (when - self.start).total_seconds() / 3600
        wind_index = round(hours)  # wind is instantaneous: nearest hour
        rain_index = math.ceil(hours)  # precipitation: the hourly bucket containing `when`
        if min(wind_index, rain_index) < 0 or max(wind_index, rain_index) >= len(self.wind_mph):
            return None
        wind = self.wind_mph[wind_index]
        rain = self.rain_in[rain_index]
        snow = self.snow_in[rain_index]
        if wind is None or rain is None or snow is None:
            return None
        return WeatherSample(wind, self.gust_mph[wind_index], rain, snow)


class OpenMeteoClient:
    def __init__(
        self,
        url: str,
        *,
        timeout: float = 25,
        cache_seconds: int = 1800,
        user_agent: str = "weather-truck-routing",
        session: requests.Session | None = None,
    ) -> None:
        self._url = url
        self._timeout = timeout
        self._cache_seconds = cache_seconds
        self._session = session or requests.Session()
        self._session.headers.update({"User-Agent": user_agent})

    def fetch(
        self, points: Iterable[Coord], start: datetime, end: datetime
    ) -> dict[GridKey, HourlySeries]:
        """Hourly series for every point, keyed by `grid_key(point)`.

        Whole UTC days are requested so that different trips on the same days
        share cache entries. Points with no forecast are simply absent.
        """
        last_day = datetime.now(UTC).date() + timedelta(days=MAX_FORECAST_DAYS)
        start_day = start.astimezone(UTC).date()
        end_day = min(end.astimezone(UTC).date(), last_day)
        if start_day > end_day:
            return {}

        keys = sorted({grid_key(point) for point in points})
        cache_keys = {key: _cache_key(key, start_day, end_day) for key in keys}
        cached = cache.get_many(cache_keys.values())
        result = {key: cached[name] for key, name in cache_keys.items() if name in cached}

        missing = [key for key in keys if key not in result]
        batches = [missing[i : i + BATCH_SIZE] for i in range(0, len(missing), BATCH_SIZE)]
        if batches:
            with ThreadPoolExecutor(max_workers=min(4, len(batches))) as pool:
                fetched_batches = list(
                    pool.map(lambda batch: self._fetch_batch(batch, start_day, end_day), batches)
                )
            fresh = {key: series for batch in fetched_batches for key, series in batch.items()}
            cache.set_many(
                {cache_keys[key]: series for key, series in fresh.items()}, self._cache_seconds
            )
            result.update(fresh)
        return result

    def _fetch_batch(
        self, keys: list[GridKey], start_day: date, end_day: date
    ) -> dict[GridKey, HourlySeries]:
        params = {
            "latitude": ",".join(f"{lat:.2f}" for lat, _ in keys),
            "longitude": ",".join(f"{lon:.2f}" for _, lon in keys),
            "hourly": HOURLY_FIELDS,
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timezone": "GMT",
            "start_date": start_day.isoformat(),
            "end_date": end_day.isoformat(),
        }
        try:
            response = self._session.get(self._url, params=params, timeout=self._timeout)
        except requests.RequestException as error:
            logger.warning("Open-Meteo request failed: %s", error)
            raise UpstreamError(
                "weather", "The weather service did not respond. Please try again."
            ) from error
        if response.status_code == 429:
            raise UpstreamError(
                "weather", "The weather service is rate-limiting us. Please retry in a minute."
            )
        try:
            body = response.json()
        except ValueError as error:
            raise UpstreamError("weather", "The weather service sent an invalid reply.") from error
        if response.status_code != 200:
            logger.warning("Open-Meteo error %s: %s", response.status_code, body)
            raise UpstreamError("weather", "The weather service could not provide a forecast.")

        # One location comes back as an object, several as a list in request order.
        locations = body if isinstance(body, list) else [body]
        if len(locations) != len(keys):
            raise UpstreamError("weather", "The weather service sent an incomplete reply.")
        return {
            key: _to_series(location["hourly"])
            for key, location in zip(keys, locations, strict=True)
        }


def _cache_key(key: GridKey, start_day: date, end_day: date) -> str:
    return f"wx:{key[0]:.2f}:{key[1]:.2f}:{start_day:%Y%m%d}:{end_day:%Y%m%d}"


def _to_series(hourly: dict) -> HourlySeries:
    rain = hourly["rain"]
    showers = hourly["showers"]
    liquid = [
        None if r is None and s is None else (r or 0.0) + (s or 0.0)
        for r, s in zip(rain, showers, strict=True)
    ]
    return HourlySeries(
        start=datetime.fromisoformat(hourly["time"][0]).replace(tzinfo=UTC),
        wind_mph=hourly["wind_speed_10m"],
        gust_mph=hourly["wind_gusts_10m"],
        rain_in=liquid,
        snow_in=hourly["snowfall"],
    )

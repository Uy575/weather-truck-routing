"""Route options from OSRM.

OSRM is asked for alternatives first. It often returns fewer than three,
especially on long trips, so the client then builds more options itself:

  1. Partial alternatives. OSRM offers alternatives far more readily for
     shorter trips, so the main route is split at a pivot point and an
     alternative for one part is joined to the main route for the rest.
  2. Via-points. A route is forced through a point offset to one side of the
     main route.

A generated option is kept only if it is not much slower than the fastest
route, is genuinely a different road, and does not drive out and back along
the same road (which a via-point that is not on a through road causes).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import requests
from django.core.cache import cache

from ..domain.geo import (
    METERS_PER_MILE,
    Coord,
    bearing_deg,
    fast_miles,
    haversine_miles,
    offset_point,
)
from ..domain.sampling import RoutePath
from .errors import NoRouteError, UpstreamError

logger = logging.getLogger(__name__)

WANTED_ROUTES = 3
MAX_EXTRA_REQUESTS = 8  # cap on the additional OSRM calls spent looking for options
MAX_SLOWDOWN = 1.6  # a generated route may take at most 60% longer than the fastest
SIMILAR_SHARE = 0.8  # share of a route lying on another one that makes it a duplicate
PIVOT_FRACTION = 0.5
CONCURRENT_REQUESTS = 2


@dataclass(frozen=True)
class _Job:
    """One extra OSRM request and how to turn its result into a full route."""

    points: list[Coord]
    alternatives: int
    complete: Callable[[RoutePath], RoutePath]


class OsrmClient:
    def __init__(
        self,
        base_url: str,
        *,
        duration_factor: float = 1.0,
        timeout: float = 25,
        cache_seconds: int = 0,
        user_agent: str = "weather-truck-routing",
        session: requests.Session | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._duration_factor = duration_factor
        self._cache_seconds = cache_seconds
        self._timeout = timeout
        self._session = session or requests.Session()
        self._session.headers.update({"User-Agent": user_agent})

    def routes(self, origin: Coord, destination: Coord) -> list[RoutePath]:
        """Up to three distinct routes. The first is OSRM's own preferred route.

        Roads do not change from minute to minute, so results are cached: when
        the user only changes the departure, load or sampling interval, the
        routing API is not called again.
        """
        key = (
            f"routes:{origin[0]:.4f},{origin[1]:.4f}:{destination[0]:.4f},{destination[1]:.4f}"
            f":{self._duration_factor}"
        )
        cached = cache.get(key) if self._cache_seconds else None
        if cached is not None:
            return cached
        found = self._find_routes(origin, destination)
        if self._cache_seconds:
            cache.set(key, found, self._cache_seconds)
        return found

    def _find_routes(self, origin: Coord, destination: Coord) -> list[RoutePath]:
        found = self._request([origin, destination], alternatives=WANTED_ROUTES)
        if not found:
            raise NoRouteError("No drivable route was found between these places.")
        found = found[:WANTED_ROUTES]
        limit = min(path.total_seconds for path in found) * MAX_SLOWDOWN

        if len(found) < WANTED_ROUTES:
            # Jobs run two at a time; later ones are skipped once we have enough.
            jobs = self._option_jobs(found[0], origin, destination)[:MAX_EXTRA_REQUESTS]
            with ThreadPoolExecutor(max_workers=CONCURRENT_REQUESTS) as pool:
                for start in range(0, len(jobs), CONCURRENT_REQUESTS):
                    batch = jobs[start : start + CONCURRENT_REQUESTS]
                    for candidates in pool.map(self._run_job, batch):
                        for candidate in candidates:
                            if len(found) < WANTED_ROUTES and _acceptable(candidate, found, limit):
                                found.append(candidate)
                    if len(found) == WANTED_ROUTES:
                        break
        return found

    def _option_jobs(self, main: RoutePath, origin: Coord, destination: Coord) -> list[_Job]:
        """Requests that may yield another option, most promising first."""
        mile = main.total_miles * PIVOT_FRACTION
        pivot, _ = main.locate(mile)
        head, tail = main.section(0, mile), main.section(mile, main.total_miles)
        jobs = [
            _Job([origin, pivot], WANTED_ROUTES, lambda part: part.joined(tail)),
            _Job([pivot, destination], WANTED_ROUTES, lambda part: head.joined(part)),
        ]
        jobs.extend(
            _Job([origin, via, destination], 0, lambda path: path)
            for via in _via_candidates(main, origin, destination)
        )
        return jobs

    def _run_job(self, job: _Job) -> list[RoutePath]:
        return [job.complete(path) for path in self._try(job.points, job.alternatives)]

    def _try(self, points: list[Coord], alternatives: int = 0) -> list[RoutePath]:
        """A generated option is a bonus: if the request fails, carry on without it."""
        try:
            return self._request(points, alternatives=alternatives)
        except (UpstreamError, NoRouteError) as error:
            logger.info("Extra route option skipped: %s", error)
            return []

    def _request(self, points: list[Coord], *, alternatives: int) -> list[RoutePath]:
        path = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in points)
        params = {
            "overview": "full",
            "geometries": "geojson",
            "annotations": "duration,distance",
            "alternatives": str(alternatives) if alternatives else "false",
            "continue_straight": "true",
        }
        try:
            response = self._session.get(
                f"{self._base_url}/route/v1/driving/{path}", params=params, timeout=self._timeout
            )
            body = response.json()
        except (requests.RequestException, ValueError) as error:
            logger.warning("OSRM request failed: %s", error)
            raise UpstreamError(
                "routing", "The routing service did not respond. Please try again."
            ) from error

        code = body.get("code")
        if code in ("NoRoute", "NoSegment"):
            raise NoRouteError("No drivable route was found between these places.")
        if code != "Ok":
            logger.warning("OSRM error %s: %s", code, body.get("message"))
            raise UpstreamError("routing", "The routing service could not plan this trip.")
        return [self._to_path(route) for route in body.get("routes", [])]

    def _to_path(self, route: dict) -> RoutePath:
        coords: list[Coord] = [(lon, lat) for lon, lat in route["geometry"]["coordinates"]]
        meters: list[float] = []
        seconds: list[float] = []
        for leg in route.get("legs", []):
            annotation = leg.get("annotation") or {}
            meters.extend(annotation.get("distance", []))
            seconds.extend(annotation.get("duration", []))

        if len(meters) != len(coords) - 1 or len(seconds) != len(coords) - 1:
            # Per-segment data is missing or misaligned: measure the line and
            # spread the route's total duration over it by distance.
            miles = [haversine_miles(a, b) for a, b in zip(coords, coords[1:], strict=False)]
            total = sum(miles) or 1.0
            seconds = [route["duration"] * mile / total for mile in miles]
        else:
            miles = [value / METERS_PER_MILE for value in meters]

        return RoutePath.from_segments(
            coords, miles, [value * self._duration_factor for value in seconds]
        )


def _via_candidates(main: RoutePath, origin: Coord, destination: Coord) -> list[Coord]:
    """Points to either side of the main route to force a different road through.

    Ordered so that consecutive candidates sit on opposite sides, which keeps
    two generated options from hugging the same side of the main route.
    """
    straight = haversine_miles(origin, destination)
    heading = bearing_deg(origin, destination)
    candidates = []
    for share in (0.15, 0.3):
        offset = min(120.0, max(8.0, straight * share))
        for fraction in (0.5, 0.35, 0.65):
            anchor, _ = main.locate(main.total_miles * fraction)
            for side in (90, -90):
                candidates.append(offset_point(anchor, heading + side, offset))
    return candidates


def _acceptable(candidate: RoutePath | None, existing: list[RoutePath], max_seconds: float) -> bool:
    if candidate is None or candidate.total_seconds > max_seconds:
        return False
    if doubles_back(candidate):
        return False
    return not any(_similar(candidate, other) for other in existing)


def _similar(candidate: RoutePath, other: RoutePath, samples: int = 40) -> bool:
    """True when most of `candidate` runs along `other`."""
    reference_count = 240
    spacing = other.total_miles / reference_count
    reference = [other.locate(spacing * i)[0] for i in range(reference_count + 1)]
    tolerance = spacing / 2 + 1.5

    near = 0
    for index in range(1, samples):
        point, _ = candidate.locate(candidate.total_miles * index / samples)
        if any(fast_miles(point, ref) <= tolerance for ref in reference):
            near += 1
    return near / (samples - 1) >= SIMILAR_SHARE


def doubles_back(path: RoutePath, samples: int = 400) -> bool:
    """True when the route drives out along a road and back along the same road.

    A forced via-point that is not on a through road makes the router leave the
    highway, touch the point and return: a detour no driver would take. Such a
    spur shows up as places the route passes twice, miles apart along the way.
    """
    spacing = path.total_miles / samples
    if spacing <= 0:
        return False
    points = [path.locate(spacing * index)[0] for index in range(samples + 1)]
    tolerance = spacing / 2 + 0.3
    # Ignore neighbours along the route, and interchange loops shorter than 3 miles.
    min_gap = max(3, int(3.0 / spacing) + 1)

    revisits = 0
    for index, point in enumerate(points):
        if any(fast_miles(point, other) <= tolerance for other in points[index + min_gap :]):
            revisits += 1
            if revisits >= 3:
                return True
    return False

"""Turns a trip request into scored, ranked routes.

Routing and weather clients are passed in, so tests run with fakes and no
network access.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

from ..domain.geo import Coord
from ..domain.recommend import RouteScore, rank_routes
from ..domain.risk import Assessment, RiskLevel, assess
from ..domain.sampling import RoutePath, checkpoint_miles, coverage_spans
from .weather import GridKey, HourlySeries, WeatherSample, grid_key

MAX_DISPLAY_POINTS = 3000
FORECAST_WINDOW = timedelta(hours=48)  # matches the heatmap so both share cache entries


class Router(Protocol):
    def routes(self, origin: Coord, destination: Coord) -> list[RoutePath]: ...


class WeatherSource(Protocol):
    def fetch(self, points, start: datetime, end: datetime) -> dict[GridKey, HourlySeries]: ...


@dataclass(frozen=True)
class TripRequest:
    origin: Coord
    destination: Coord
    departure: datetime  # timezone-aware
    load_lbs: float
    interval_miles: int


@dataclass(frozen=True)
class Checkpoint:
    mile: float
    coord: Coord
    eta: datetime
    span: tuple[float, float]  # the miles of road this checkpoint stands for
    weather: WeatherSample | None
    assessment: Assessment | None  # None when no forecast covers the ETA


def plan_trip(request: TripRequest, router: Router, weather: WeatherSource) -> dict:
    paths = router.routes(request.origin, request.destination)

    # Place checkpoints first so that one batched weather call covers every route.
    placed = [_place_checkpoints(path, request) for path in paths]
    latest_arrival = max(
        request.departure + timedelta(seconds=path.total_seconds) for path in paths
    )
    series = weather.fetch(
        [coord for route in placed for _, coord, _, _ in route],
        request.departure,
        max(latest_arrival, request.departure + FORECAST_WINDOW),
    )

    checkpoints_by_route = [
        [
            _assess_checkpoint(mile, coord, eta, span, series, request.load_lbs)
            for mile, coord, eta, span in route
        ]
        for route in placed
    ]

    route_ids = [f"route-{index + 1}" for index in range(len(paths))]
    scores = [
        _score(route_id, path, checkpoints)
        for route_id, path, checkpoints in zip(route_ids, paths, checkpoints_by_route, strict=True)
    ]
    ranking = rank_routes(scores)

    fastest = min(scores, key=lambda score: score.duration_seconds).route_id
    shortest = route_ids[min(range(len(paths)), key=lambda i: paths[i].total_miles)]
    routes = []
    for index, (path, checkpoints, score) in enumerate(
        zip(paths, checkpoints_by_route, scores, strict=True)
    ):
        route_id = route_ids[index]
        tags = [
            tag
            for tag, holder in (("Fastest", fastest), ("Shortest", shortest))
            if holder == route_id and len(paths) > 1
        ]
        routes.append(
            _serialize_route(
                route_id=route_id,
                name=f"Route {chr(ord('A') + index)}",
                rank=ranking.order.index(route_id) + 1,
                tags=tags,
                path=path,
                checkpoints=checkpoints,
                score=score,
                departure=request.departure,
            )
        )

    return {
        "departure": request.departure.isoformat(),
        "load_lbs": request.load_lbs,
        "interval_miles": request.interval_miles,
        "recommended_route_id": ranking.recommended,
        "recommendation_reason": ranking.reason,
        "routes": routes,
    }


def _place_checkpoints(
    path: RoutePath, request: TripRequest
) -> list[tuple[float, Coord, datetime, tuple[float, float]]]:
    marks = checkpoint_miles(path.total_miles, request.interval_miles)
    spans = coverage_spans(marks, path.total_miles)
    placed = []
    for mark, span in zip(marks, spans, strict=True):
        coord, seconds = path.locate(mark)
        placed.append((mark, coord, request.departure + timedelta(seconds=seconds), span))
    return placed


def _assess_checkpoint(
    mile: float,
    coord: Coord,
    eta: datetime,
    span: tuple[float, float],
    series: dict[GridKey, HourlySeries],
    load_lbs: float,
) -> Checkpoint:
    hourly = series.get(grid_key(coord))
    sample = hourly.sample(eta) if hourly else None
    assessment = (
        assess(sample.wind_mph, sample.rain_in_per_hr, sample.snow_in_per_hr, load_lbs)
        if sample
        else None
    )
    return Checkpoint(mile, coord, eta, span, sample, assessment)


def _score(route_id: str, path: RoutePath, checkpoints: list[Checkpoint]) -> RouteScore:
    miles_by_level = {level: 0.0 for level in RiskLevel}
    unknown = 0.0
    for checkpoint in checkpoints:
        length = checkpoint.span[1] - checkpoint.span[0]
        if checkpoint.assessment is None:
            unknown += length
        else:
            miles_by_level[checkpoint.assessment.level] += length
    return RouteScore(route_id, path.total_seconds, miles_by_level, unknown)


def _serialize_route(
    *,
    route_id: str,
    name: str,
    rank: int,
    tags: list[str],
    path: RoutePath,
    checkpoints: list[Checkpoint],
    score: RouteScore,
    departure: datetime,
) -> dict:
    display = path.decimated(max(0.02, path.total_miles / MAX_DISPLAY_POINTS))
    known_levels = [c.assessment.level for c in checkpoints if c.assessment]
    return {
        "id": route_id,
        "name": name,
        "rank": rank,
        "tags": tags,
        "distance_miles": round(path.total_miles, 1),
        "duration_seconds": round(path.total_seconds),
        "arrival": (departure + timedelta(seconds=path.total_seconds)).isoformat(),
        "summary": {
            "miles_by_level": {level.slug: round(score.miles(level), 1) for level in RiskLevel},
            "unknown_miles": round(score.unknown_miles, 1),
            "average_risk": round(score.average_risk, 3),
            "worst_level": max(known_levels).slug if known_levels else None,
        },
        "checkpoints": [_serialize_checkpoint(i, c) for i, c in enumerate(checkpoints)],
        "segments": _risk_segments(display, checkpoints),
        "geometry": [[round(lon, 5), round(lat, 5)] for lon, lat in display.coords],
        # Seconds from departure at each geometry point: lets the UI place the truck.
        "times": [round(seconds) for seconds in display.cum_seconds],
    }


def _serialize_checkpoint(index: int, checkpoint: Checkpoint) -> dict:
    sample, assessment = checkpoint.weather, checkpoint.assessment
    return {
        "index": index,
        "mile": round(checkpoint.mile, 1),
        "lon": round(checkpoint.coord[0], 5),
        "lat": round(checkpoint.coord[1], 5),
        "eta": checkpoint.eta.isoformat(),
        "level": assessment.level.slug if assessment else None,
        "drivers": list(assessment.drivers) if assessment else [],
        "wind_mph": round(sample.wind_mph, 1) if sample else None,
        "gust_mph": round(sample.gust_mph, 1) if sample and sample.gust_mph is not None else None,
        "rain_in_per_hr": round(sample.rain_in_per_hr, 3) if sample else None,
        "snow_in_per_hr": round(sample.snow_in_per_hr, 3) if sample else None,
        "wind_level": assessment.wind_level.slug if assessment else None,
        "rain_level": assessment.rain_level.slug if assessment else None,
        "snow_level": assessment.snow_level.slug if assessment else None,
    }


def _risk_segments(path: RoutePath, checkpoints: list[Checkpoint]) -> list[dict]:
    """The route cut into stretches of one risk level, for colouring the line.

    Neighbouring checkpoints with the same level are merged into one stretch.
    """
    merged: list[tuple[str | None, float, float]] = []
    for checkpoint in checkpoints:
        level = checkpoint.assessment.level.slug if checkpoint.assessment else None
        start, end = checkpoint.span
        if merged and merged[-1][0] == level:
            merged[-1] = (level, merged[-1][1], end)
        else:
            merged.append((level, start, end))
    return [
        {
            "level": level,
            "start_mile": round(start, 1),
            "end_mile": round(end, 1),
            "coordinates": [[round(lon, 5), round(lat, 5)] for lon, lat in path.slice(start, end)],
        }
        for level, start, end in merged
    ]

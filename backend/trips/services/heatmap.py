"""Weather risk on a grid around the routes, for every hour of the forecast slider.

The grid covers only the trip corridor (points within a buffer of some route),
and its spacing adapts so that any trip, 20 miles or 2,000, uses a similar
number of points. All hours are returned in one response: moving the slider
never needs another request.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta

from ..domain.geo import MILES_PER_DEGREE_LAT, Coord, fast_miles
from ..domain.risk import assess
from .planner import WeatherSource
from .weather import grid_key

LON_STEPS_DEGREES = (0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.0)
MIN_BUFFER_MILES = 25.0
MAX_LINE_POINTS = 160
MAX_RAW_GRID = 12000  # skip spacings whose bounding-box grid is too big to filter cheaply


def build_heatmap(
    lines: list[list[Coord]],
    departure: datetime,
    load_lbs: float,
    weather: WeatherSource,
    *,
    hours: int = 48,
    max_points: int = 220,
) -> dict:
    lon_step, grid = corridor_grid(lines, max_points)
    series = weather.fetch(grid, departure, departure + timedelta(hours=hours))

    points = []
    for coord in grid:
        hourly = series.get(grid_key(coord))
        if hourly is None:
            continue
        layers: dict[str, list[float | None]] = {"risk": [], "wind": [], "rain": [], "snow": []}
        for hour in range(hours + 1):
            sample = hourly.sample(departure + timedelta(hours=hour))
            if sample is None:
                for values in layers.values():
                    values.append(None)
                continue
            result = assess(sample.wind_mph, sample.rain_in_per_hr, sample.snow_in_per_hr, load_lbs)
            layers["risk"].append(round(result.score, 2))
            layers["wind"].append(round(result.wind_score, 2))
            layers["rain"].append(round(result.rain_score, 2))
            layers["snow"].append(round(result.snow_score, 2))
        if any(value is not None for value in layers["risk"]):
            points.append({"lon": round(coord[0], 4), "lat": round(coord[1], 4), **layers})

    return {
        "start": departure.isoformat(),
        "hours": hours,
        "lon_step_deg": lon_step,
        "points": points,
    }


def corridor_grid(lines: list[list[Coord]], max_points: int) -> tuple[float, list[Coord]]:
    """The finest grid over the corridor that stays within `max_points`.

    Rows are spaced `lon_step * cos(latitude)` apart so that cells are square on
    the ground and on a Web Mercator map, which keeps the heatmap evenly dense.
    """
    reference = [point for line in lines for point in _thin(line)]
    if not reference:
        raise ValueError("At least one route line is required")
    lons = [lon for lon, _ in reference]
    lats = [lat for _, lat in reference]
    cos_lat = max(0.2, math.cos(math.radians((min(lats) + max(lats)) / 2)))

    grid: list[Coord] = []
    lon_step = LON_STEPS_DEGREES[-1]
    for lon_step in LON_STEPS_DEGREES:
        lat_step = lon_step * cos_lat
        cell_miles = lat_step * MILES_PER_DEGREE_LAT
        buffer_miles = max(MIN_BUFFER_MILES, 1.25 * cell_miles)
        pad_lat = buffer_miles / MILES_PER_DEGREE_LAT
        pad_lon = pad_lat / cos_lat

        columns = range(
            math.floor((min(lons) - pad_lon) / lon_step),
            math.ceil((max(lons) + pad_lon) / lon_step) + 1,
        )
        rows = range(
            math.floor((min(lats) - pad_lat) / lat_step),
            math.ceil((max(lats) + pad_lat) / lat_step) + 1,
        )
        if len(columns) * len(rows) > MAX_RAW_GRID:
            continue
        grid = [
            (column * lon_step, row * lat_step)
            for row in rows
            for column in columns
            if _near_any((column * lon_step, row * lat_step), reference, buffer_miles)
        ]
        if len(grid) <= max_points:
            break
    return lon_step, grid


def _thin(line: list[Coord]) -> list[Coord]:
    stride = max(1, math.ceil(len(line) / MAX_LINE_POINTS))
    thinned = line[::stride]
    if line and thinned[-1] != line[-1]:
        thinned.append(line[-1])
    return thinned


def _near_any(point: Coord, reference: list[Coord], limit_miles: float) -> bool:
    limit_lat = limit_miles / MILES_PER_DEGREE_LAT
    for other in reference:
        # Cheap latitude reject before the real distance.
        if abs(other[1] - point[1]) <= limit_lat and fast_miles(point, other) <= limit_miles:
            return True
    return False

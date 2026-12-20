"""Small geometry helpers. Coordinates are (lon, lat) pairs, as in GeoJSON."""

from __future__ import annotations

import math

EARTH_RADIUS_MILES = 3958.7613
METERS_PER_MILE = 1609.344
MILES_PER_DEGREE_LAT = 69.0

Coord = tuple[float, float]


def haversine_miles(a: Coord, b: Coord) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_MILES * math.asin(min(1.0, math.sqrt(h)))


def fast_miles(a: Coord, b: Coord) -> float:
    """Equirectangular distance: accurate enough below ~100 miles and much cheaper."""
    mean_lat = math.radians((a[1] + b[1]) / 2)
    dx = (b[0] - a[0]) * math.cos(mean_lat)
    dy = b[1] - a[1]
    return math.hypot(dx, dy) * MILES_PER_DEGREE_LAT


def lerp_coord(a: Coord, b: Coord, t: float) -> Coord:
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def offset_point(origin: Coord, bearing_deg: float, miles: float) -> Coord:
    """Point `miles` away from `origin` along `bearing_deg` (0 = north)."""
    bearing = math.radians(bearing_deg)
    d_lat = miles * math.cos(bearing) / MILES_PER_DEGREE_LAT
    d_lon = (
        miles
        * math.sin(bearing)
        / (MILES_PER_DEGREE_LAT * max(0.1, math.cos(math.radians(origin[1]))))
    )
    return (origin[0] + d_lon, origin[1] + d_lat)


def bearing_deg(a: Coord, b: Coord) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    x = math.sin(lon2 - lon1) * math.cos(lat2)
    y = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(lon2 - lon1)
    return (math.degrees(math.atan2(x, y)) + 360) % 360

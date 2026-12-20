import pytest
from django.core.cache import cache

from trips.domain.sampling import RoutePath
from trips.services.errors import NoRouteError, UpstreamError
from trips.services.routing import OsrmClient, _acceptable, _similar, doubles_back

MILES_PER_DEGREE = 69.0


def path_through(points, mph=60.0):
    """A route through (lon, lat) points near the equator, where 1 degree is ~69 miles."""
    miles = [
        ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5 * MILES_PER_DEGREE
        for a, b in zip(points, points[1:], strict=False)
    ]
    return RoutePath.from_segments(points, miles, [mile / mph * 3600 for mile in miles])


STRAIGHT = path_through([(0.0, 0.0), (5.0, 0.0), (10.0, 0.0)])
# Leaves the main road at lon 5, drives 35 miles north to a via-point, and comes back.
WITH_SPUR = path_through([(0.0, 0.0), (5.0, 0.0), (5.0, 0.5), (5.0, 0.0), (10.0, 0.0)])
NORTHERN = path_through([(0.0, 0.0), (5.0, 1.5), (10.0, 0.0)])


def test_a_direct_route_does_not_double_back():
    assert not doubles_back(STRAIGHT)
    assert not doubles_back(NORTHERN)


def test_an_out_and_back_spur_is_detected():
    assert doubles_back(WITH_SPUR)


def test_a_route_on_a_different_road_is_not_similar():
    assert not _similar(NORTHERN, STRAIGHT)
    assert _similar(STRAIGHT, STRAIGHT)


def test_generated_options_must_be_distinct_sane_and_not_too_slow():
    limit = STRAIGHT.total_seconds * 1.6
    assert _acceptable(NORTHERN, [STRAIGHT], limit)
    assert not _acceptable(None, [STRAIGHT], limit)
    assert not _acceptable(WITH_SPUR, [STRAIGHT], limit)  # spur
    assert not _acceptable(STRAIGHT, [STRAIGHT], limit)  # duplicate
    assert not _acceptable(NORTHERN, [STRAIGHT], STRAIGHT.total_seconds * 1.01)  # too slow


# --- OSRM client, against canned responses -----------------------------------


class StubResponse:
    def __init__(self, body):
        self._body = body

    def json(self):
        return self._body


class StubSession:
    """Answers every request with the same body and records the URLs asked for."""

    def __init__(self, body):
        self.body = body
        self.headers = {}
        self.urls = []

    def get(self, url, params=None, timeout=None):
        self.urls.append(url)
        return StubResponse(self.body)


def osrm_route(coordinates, meters, seconds):
    return {
        "duration": sum(seconds),
        "geometry": {"coordinates": coordinates},
        "legs": [{"annotation": {"distance": meters, "duration": seconds}}],
    }


THREE_ROUTES = {
    "code": "Ok",
    "routes": [
        osrm_route([[0, 0], [1, 0], [2, 0]], [1609.344, 3218.688], [60, 120]),
        osrm_route([[0, 0], [1, 1], [2, 0]], [8046.72, 8046.72], [300, 300]),
        osrm_route([[0, 0], [1, -1], [2, 0]], [8046.72, 8046.72], [400, 400]),
    ],
}


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


def test_osrm_routes_use_per_segment_distance_and_truck_adjusted_time():
    client = OsrmClient("http://osrm.test", duration_factor=1.5, session=StubSession(THREE_ROUTES))
    paths = client.routes((0, 0), (2, 0))
    assert len(paths) == 3
    assert paths[0].cum_miles == pytest.approx([0, 1, 3])
    assert paths[0].cum_seconds == pytest.approx([0, 90, 270])  # 60 s and 120 s, x1.5


def test_three_osrm_routes_need_no_extra_requests():
    session = StubSession(THREE_ROUTES)
    OsrmClient("http://osrm.test", session=session).routes((0, 0), (2, 0))
    assert len(session.urls) == 1


def test_routes_are_cached_between_plans():
    session = StubSession(THREE_ROUTES)
    client = OsrmClient("http://osrm.test", session=session, cache_seconds=60)
    first = client.routes((0, 0), (2, 0))
    second = client.routes((0, 0), (2, 0))
    assert len(session.urls) == 1
    assert second[0].cum_miles == first[0].cum_miles


def test_missing_annotations_fall_back_to_measured_distance():
    route = {"duration": 1000, "geometry": {"coordinates": [[0, 0], [1, 0], [3, 0]]}, "legs": []}
    session = StubSession({"code": "Ok", "routes": [route] * 3})
    path = OsrmClient("http://osrm.test", session=session).routes((0, 0), (3, 0))[0]
    assert path.total_seconds == pytest.approx(1000)
    assert path.cum_seconds[1] == pytest.approx(1000 / 3, rel=1e-3)  # a third of the distance
    assert path.total_miles == pytest.approx(3 * 69.1, rel=0.01)


def test_no_route_and_service_errors_are_distinguished():
    no_route = OsrmClient("http://osrm.test", session=StubSession({"code": "NoRoute"}))
    with pytest.raises(NoRouteError):
        no_route.routes((0, 0), (2, 0))
    broken = OsrmClient("http://osrm.test", session=StubSession({"code": "InvalidQuery"}))
    with pytest.raises(UpstreamError):
        broken.routes((0, 0), (2, 0))

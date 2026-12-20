from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from trips.services import clients
from trips.services.errors import NoRouteError, UpstreamError

from .fakes import FakeRouter, FakeWeather, calm, direct_route, northern_route


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()  # throttle counters live in the cache
    yield
    cache.clear()


@pytest.fixture
def api(monkeypatch):
    departure = timezone.now().replace(minute=0, second=0, microsecond=0) + timedelta(hours=2)
    monkeypatch.setattr(clients, "router", lambda: FakeRouter([direct_route(), northern_route()]))
    monkeypatch.setattr(clients, "weather", lambda: FakeWeather(calm, start=departure))
    client = APIClient()
    client.departure = departure
    return client


def plan_body(departure, **overrides):
    body = {
        "origin": {"lat": 40.0, "lon": -100.0, "label": "Origin"},
        "destination": {"lat": 40.0, "lon": -98.0, "label": "Destination"},
        "departure": departure.isoformat(),
        "load_lbs": 42000,
        "interval_miles": 25,
    }
    body.update(overrides)
    return body


def test_health():
    assert APIClient().get("/api/health/").json() == {"status": "ok"}


def test_plan_returns_ranked_routes(api):
    response = api.post("/api/plan/", plan_body(api.departure), format="json")
    assert response.status_code == 200
    body = response.json()
    assert body["recommended_route_id"] == "route-1"
    assert [route["rank"] for route in body["routes"]] == [1, 2]
    route = body["routes"][0]
    assert {"checkpoints", "segments", "geometry", "times", "summary"} <= route.keys()
    assert len(route["checkpoints"]) == 5


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"interval_miles": 30}, "interval_miles"),
        ({"load_lbs": -1}, "load_lbs"),
        ({"load_lbs": 999_999}, "load_lbs"),
        ({"origin": {"lat": 95, "lon": -100}}, "origin"),
        ({"destination": {"lat": 40.0, "lon": -100.0}}, "destination"),
    ],
)
def test_plan_rejects_invalid_input(api, overrides, field):
    response = api.post("/api/plan/", plan_body(api.departure, **overrides), format="json")
    assert response.status_code == 400
    assert field in response.json()


def test_plan_rejects_a_past_departure(api):
    past = timezone.now() - timedelta(days=2)
    response = api.post("/api/plan/", plan_body(past), format="json")
    assert response.status_code == 400
    assert "departure" in response.json()


def test_plan_rejects_a_departure_beyond_the_forecast(api):
    far = timezone.now() + timedelta(days=30)
    response = api.post("/api/plan/", plan_body(far), format="json")
    assert response.status_code == 400
    assert "departure" in response.json()


def test_no_route_is_a_422(api, monkeypatch):
    class NoRoute:
        def routes(self, origin, destination):
            raise NoRouteError("No drivable route was found between these places.")

    monkeypatch.setattr(clients, "router", NoRoute)
    response = api.post("/api/plan/", plan_body(api.departure), format="json")
    assert response.status_code == 422
    assert "No drivable route" in response.json()["detail"]


def test_upstream_failure_is_a_502_with_a_readable_message(api, monkeypatch):
    class Down:
        def fetch(self, points, start, end):
            raise UpstreamError("weather", "The weather service did not respond.")

    monkeypatch.setattr(clients, "weather", Down)
    response = api.post("/api/plan/", plan_body(api.departure), format="json")
    assert response.status_code == 502
    assert response.json() == {
        "detail": "The weather service did not respond.",
        "service": "weather",
    }


def test_heatmap(api):
    body = {
        "lines": [[[-100.0, 40.0], [-99.0, 40.0], [-98.0, 40.0]]],
        "departure": api.departure.isoformat(),
        "load_lbs": 42000,
    }
    response = api.post("/api/heatmap/", body, format="json")
    assert response.status_code == 200
    data = response.json()
    assert data["hours"] == 48
    assert data["points"]
    assert len(data["points"][0]["risk"]) == 49


def test_heatmap_rejects_bad_coordinates(api):
    body = {
        "lines": [[[-100.0, 140.0], [-99.0, 40.0]]],
        "departure": api.departure.isoformat(),
        "load_lbs": 42000,
    }
    assert api.post("/api/heatmap/", body, format="json").status_code == 400


def test_geocode(api, monkeypatch):
    class Places:
        def search(self, query):
            return [{"label": f"{query}, Colorado", "lat": 39.7, "lon": -104.9}]

    monkeypatch.setattr(clients, "geocoder", Places)
    response = api.get("/api/geocode/", {"q": "Denver"})
    assert response.json() == {
        "results": [{"label": "Denver, Colorado", "lat": 39.7, "lon": -104.9}]
    }


def test_geocode_needs_two_characters(api):
    assert api.get("/api/geocode/", {"q": "D"}).status_code == 400

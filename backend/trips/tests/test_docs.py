"""The Swagger page must exist and must describe what the API really returns."""

from rest_framework.test import APIClient

from trips.schema import (
    CheckpointSerializer,
    HeatmapResponseSerializer,
    HeatPointSerializer,
    PlanResponseSerializer,
    RouteSegmentSerializer,
    RouteSerializer,
    RouteSummarySerializer,
)
from trips.services.heatmap import build_heatmap
from trips.services.planner import TripRequest, plan_trip

from .fakes import DEPARTURE, FakeRouter, FakeWeather, calm, direct_route


def fields(serializer_class) -> set[str]:
    return set(serializer_class().fields)


def test_swagger_page_and_schema_are_served():
    client = APIClient()
    assert client.get("/api/docs/").status_code == 200
    schema = client.get("/api/schema/", {"format": "json"}).json()
    assert set(schema["paths"]) == {
        "/api/geocode/",
        "/api/health/",
        "/api/heatmap/",
        "/api/plan/",
    }
    plan = schema["paths"]["/api/plan/"]["post"]
    assert set(plan["responses"]) == {"200", "400", "422", "502"}
    assert "Open-Meteo" in plan["description"]


def test_documented_plan_fields_match_a_real_response():
    request = TripRequest((-100.0, 40.0), (-98.0, 40.0), DEPARTURE, 42_000, 25)
    plan = plan_trip(request, FakeRouter([direct_route()]), FakeWeather(calm))
    route = plan["routes"][0]

    assert set(plan) == fields(PlanResponseSerializer)
    assert set(route) == fields(RouteSerializer)
    assert set(route["summary"]) == fields(RouteSummarySerializer)
    assert set(route["checkpoints"][0]) == fields(CheckpointSerializer)
    assert set(route["segments"][0]) == fields(RouteSegmentSerializer)


def test_documented_heatmap_fields_match_a_real_response():
    line = [(-100.0, 40.0), (-99.0, 40.0)]
    heatmap = build_heatmap([line], DEPARTURE, 42_000, FakeWeather(calm))
    assert set(heatmap) == fields(HeatmapResponseSerializer)
    assert set(heatmap["points"][0]) == fields(HeatPointSerializer)

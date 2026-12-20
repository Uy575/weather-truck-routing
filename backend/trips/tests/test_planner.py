from datetime import timedelta

import pytest

from trips.services.heatmap import build_heatmap, corridor_grid
from trips.services.planner import TripRequest, plan_trip

from .fakes import DEPARTURE, FakeRouter, FakeWeather, calm, direct_route, northern_route


def trip(load_lbs=20_000, interval_miles=25):
    return TripRequest(
        origin=(-100.0, 40.0),
        destination=(-98.0, 40.0),
        departure=DEPARTURE,
        load_lbs=load_lbs,
        interval_miles=interval_miles,
    )


def windy_midpoint(lat, lon, hour):
    """50 mph wind in a small cell around the middle of the direct route."""
    in_cell = abs(lon + 99.0) < 0.3 and lat < 40.5
    return (50.0 if in_cell else 5.0, 0.0, 0.0)


def routes_by_name(plan):
    return {route["name"]: route for route in plan["routes"]}


def test_calm_weather_recommends_the_fastest_route():
    plan = plan_trip(trip(), FakeRouter([direct_route(), northern_route()]), FakeWeather(calm))
    assert plan["recommended_route_id"] == "route-1"
    assert "travel time" in plan["recommendation_reason"]
    route_a = routes_by_name(plan)["Route A"]
    assert route_a["rank"] == 1
    assert route_a["tags"] == ["Fastest", "Shortest"]
    assert route_a["summary"]["miles_by_level"]["low"] == 100
    assert route_a["summary"]["worst_level"] == "low"


def test_checkpoints_are_spaced_by_the_interval_with_etas_along_the_route():
    plan = plan_trip(trip(interval_miles=25), FakeRouter([direct_route()]), FakeWeather(calm))
    checkpoints = plan["routes"][0]["checkpoints"]
    assert [c["mile"] for c in checkpoints] == [0, 25, 50, 75, 100]
    assert [c["lon"] for c in checkpoints] == [-100, -99.5, -99, -98.5, -98]
    etas = [c["eta"] for c in checkpoints]
    assert etas[0] == DEPARTURE.isoformat()
    assert etas[2] == (DEPARTURE + timedelta(hours=1)).isoformat()
    assert etas[-1] == (DEPARTURE + timedelta(hours=2)).isoformat()
    assert plan["routes"][0]["arrival"] == etas[-1]


def test_severe_wind_on_the_fast_route_moves_the_recommendation():
    plan = plan_trip(
        trip(load_lbs=20_000),
        FakeRouter([direct_route(), northern_route()]),
        FakeWeather(windy_midpoint),
    )
    routes = routes_by_name(plan)
    # The mile-50 checkpoint stands for miles 37.5-62.5 of the direct route.
    assert routes["Route A"]["summary"]["miles_by_level"]["severe"] == 25
    assert routes["Route B"]["summary"]["miles_by_level"]["severe"] == 0
    assert plan["recommended_route_id"] == "route-2"
    assert "Severe miles" in plan["recommendation_reason"]
    middle = routes["Route A"]["checkpoints"][2]
    assert (middle["level"], middle["drivers"], middle["wind_mph"]) == ("severe", ["wind"], 50)


def test_load_weight_changes_the_outcome_for_the_same_weather():
    plan = plan_trip(
        trip(load_lbs=35_000),  # over 30,000 lb: 50 mph wind becomes No Travel
        FakeRouter([direct_route(), northern_route()]),
        FakeWeather(windy_midpoint),
    )
    summary = routes_by_name(plan)["Route A"]["summary"]
    assert summary["miles_by_level"]["no_travel"] == 25
    assert summary["miles_by_level"]["severe"] == 0
    assert summary["worst_level"] == "no_travel"
    assert "No Travel miles" in plan["recommendation_reason"]


def test_weather_is_read_at_the_arrival_time_not_the_departure_time():
    def storm_after_90_minutes(lat, lon, hour):
        # Heavy rain everywhere, but only from two hours after departure.
        return (5.0, 0.7 if hour >= 2 else 0.0, 0.0)

    plan = plan_trip(trip(), FakeRouter([direct_route()]), FakeWeather(storm_after_90_minutes))
    levels = [c["level"] for c in plan["routes"][0]["checkpoints"]]
    # ETAs are 0h, 0.5h, 1h, 1.5h and 2h after departure. Rain is the total for
    # the hour containing the ETA, so the 1.5h checkpoint already sees the storm.
    assert levels == ["low", "low", "low", "severe", "severe"]


def test_checkpoints_beyond_the_forecast_are_unknown_not_low():
    plan = plan_trip(trip(), FakeRouter([direct_route()]), FakeWeather(calm, hours=2))
    route = plan["routes"][0]
    assert [c["level"] for c in route["checkpoints"]] == ["low", "low", "low", None, None]
    assert route["summary"]["unknown_miles"] == 37.5
    assert route["summary"]["miles_by_level"]["low"] == 62.5
    assert route["segments"][-1]["level"] is None


def test_segments_tile_the_route_and_merge_equal_neighbours():
    plan = plan_trip(trip(), FakeRouter([direct_route()]), FakeWeather(windy_midpoint))
    segments = plan["routes"][0]["segments"]
    assert [(s["level"], s["start_mile"], s["end_mile"]) for s in segments] == [
        ("low", 0, 37.5),
        ("severe", 37.5, 62.5),
        ("low", 62.5, 100),
    ]
    for before, after in zip(segments, segments[1:], strict=False):
        assert before["coordinates"][-1] == after["coordinates"][0]


def test_one_weather_request_covers_every_route():
    weather = FakeWeather(calm)
    plan_trip(trip(), FakeRouter([direct_route(), northern_route()]), weather)
    assert weather.calls == 1


def test_route_geometry_carries_times_for_the_truck_marker():
    plan = plan_trip(trip(), FakeRouter([direct_route()]), FakeWeather(calm))
    route = plan["routes"][0]
    assert len(route["geometry"]) == len(route["times"])
    assert route["times"][0] == 0
    assert route["times"][-1] == route["duration_seconds"] == 7200


# --- Heatmap -----------------------------------------------------------------


def test_corridor_grid_respects_the_point_budget_and_hugs_the_route():
    line = [(-100.0 + i * 0.1, 40.0) for i in range(81)]  # ~425 miles
    lon_step, grid = corridor_grid([line], max_points=220)
    assert 0 < len(grid) <= 220
    assert lon_step in (0.3, 0.4, 0.5, 0.75)
    # Nothing far from the route.
    assert all(38.5 < lat < 41.5 for _, lat in grid)
    assert all(-101.5 < lon < -90.5 for lon, _ in grid)


def test_short_trips_get_a_fine_grid():
    lon_step, grid = corridor_grid([[(-100.0, 40.0), (-99.8, 40.0)]], max_points=220)
    assert lon_step == 0.1
    assert len(grid) > 20


def test_heatmap_has_one_value_per_hour_and_applies_the_load_rules():
    def wind_40(lat, lon, hour):
        return (40.0, 0.0, 0.0)

    line = [(-100.0, 40.0), (-99.0, 40.0)]
    light = build_heatmap([line], DEPARTURE, 20_000, FakeWeather(wind_40), hours=48)
    heavy = build_heatmap([line], DEPARTURE, 45_000, FakeWeather(wind_40), hours=48)

    point = light["points"][0]
    assert light["hours"] == 48
    assert len(point["risk"]) == len(point["wind"]) == 49
    assert point["risk"][0] == pytest.approx(2.5)  # 40 mph: halfway through High
    assert heavy["points"][0]["risk"][0] == pytest.approx(3.5)  # lifted one band by load
    assert point["rain"][0] == 0


def test_heatmap_hours_past_the_forecast_are_null():
    line = [(-100.0, 40.0), (-99.0, 40.0)]
    heatmap = build_heatmap([line], DEPARTURE, 20_000, FakeWeather(calm, hours=10), hours=48)
    risk = heatmap["points"][0]["risk"]
    assert risk[9] is not None
    assert risk[10] is None

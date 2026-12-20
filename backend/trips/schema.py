"""Response shapes for the API documentation (Swagger UI at /api/docs/).

These serializers only describe the JSON that the services build; they are not
used to produce it. `test_docs.py` checks that a real plan response has exactly
the fields documented here, so the two cannot drift apart unnoticed.
"""

from __future__ import annotations

from drf_spectacular.utils import OpenApiExample
from rest_framework import serializers

from .domain.risk import RiskLevel

LEVELS = [level.slug for level in RiskLevel]
CONDITIONS = ["wind", "rain", "snow"]


def _level(help_text: str) -> serializers.ChoiceField:
    return serializers.ChoiceField(choices=LEVELS, allow_null=True, help_text=help_text)


class ErrorSerializer(serializers.Serializer):
    detail = serializers.CharField(help_text="Message that can be shown to the user as-is.")
    service = serializers.ChoiceField(
        choices=["routing", "weather", "geocoding"],
        required=False,
        help_text="Which third-party service failed (502 responses only).",
    )


class HealthSerializer(serializers.Serializer):
    status = serializers.CharField(default="ok")


class PlaceResultSerializer(serializers.Serializer):
    label = serializers.CharField()
    lat = serializers.FloatField()
    lon = serializers.FloatField()


class GeocodeResponseSerializer(serializers.Serializer):
    results = PlaceResultSerializer(many=True)


class CheckpointSerializer(serializers.Serializer):
    index = serializers.IntegerField()
    mile = serializers.FloatField(help_text="Miles from the origin along this route.")
    lon = serializers.FloatField()
    lat = serializers.FloatField()
    eta = serializers.DateTimeField(help_text="When the truck reaches this checkpoint.")
    level = _level("Worst of the three conditions. Null when no forecast covers the ETA.")
    drivers = serializers.ListField(
        child=serializers.ChoiceField(choices=CONDITIONS),
        help_text="The condition(s) responsible for `level`. Empty when Low.",
    )
    wind_mph = serializers.FloatField(allow_null=True, help_text="Sustained wind at the ETA.")
    gust_mph = serializers.FloatField(allow_null=True, help_text="Shown for information only.")
    rain_in_per_hr = serializers.FloatField(allow_null=True)
    snow_in_per_hr = serializers.FloatField(allow_null=True)
    wind_level = _level("Wind level after the load rules.")
    rain_level = _level("Rain level.")
    snow_level = _level("Snow level.")


class RouteSegmentSerializer(serializers.Serializer):
    level = _level("Risk level of this stretch. Null when there is no forecast.")
    start_mile = serializers.FloatField()
    end_mile = serializers.FloatField()
    coordinates = serializers.ListField(
        child=serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=2),
        help_text="[lon, lat] pairs.",
    )


class MilesByLevelSerializer(serializers.Serializer):
    low = serializers.FloatField()
    moderate = serializers.FloatField()
    high = serializers.FloatField()
    severe = serializers.FloatField()
    no_travel = serializers.FloatField()


class RouteSummarySerializer(serializers.Serializer):
    miles_by_level = MilesByLevelSerializer()
    unknown_miles = serializers.FloatField(help_text="Miles with no forecast at the ETA.")
    average_risk = serializers.FloatField(
        help_text="Distance-weighted mean level: Low=0 ... No Travel=4."
    )
    worst_level = _level("Worst level met anywhere on the route.")


class RouteSerializer(serializers.Serializer):
    id = serializers.CharField()
    name = serializers.CharField()
    rank = serializers.IntegerField(help_text="1 is the recommended route.")
    tags = serializers.ListField(child=serializers.CharField(), help_text="Fastest, Shortest.")
    distance_miles = serializers.FloatField()
    duration_seconds = serializers.IntegerField(help_text="Truck travel time, nonstop.")
    arrival = serializers.DateTimeField()
    summary = RouteSummarySerializer()
    checkpoints = CheckpointSerializer(many=True)
    segments = RouteSegmentSerializer(
        many=True, help_text="The route cut into stretches of one risk level, for drawing."
    )
    geometry = serializers.ListField(
        child=serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=2),
        help_text="[lon, lat] pairs for the whole route.",
    )
    times = serializers.ListField(
        child=serializers.IntegerField(),
        help_text="Seconds from departure at each geometry point.",
    )


class PlanResponseSerializer(serializers.Serializer):
    departure = serializers.DateTimeField()
    load_lbs = serializers.FloatField()
    interval_miles = serializers.IntegerField()
    recommended_route_id = serializers.CharField()
    recommendation_reason = serializers.CharField(
        help_text="Which ranking rule decided between the best two routes."
    )
    routes = RouteSerializer(many=True)


def _hourly(help_text: str) -> serializers.ListField:
    return serializers.ListField(
        child=serializers.FloatField(allow_null=True),
        help_text=f"{help_text} One 0-4 score per hour from departure; null past the forecast.",
    )


class HeatPointSerializer(serializers.Serializer):
    lon = serializers.FloatField()
    lat = serializers.FloatField()
    risk = _hourly("Worst of wind, rain and snow, with the load rules applied.")
    wind = _hourly("Wind only.")
    rain = _hourly("Rain only.")
    snow = _hourly("Snow only.")


class HeatmapResponseSerializer(serializers.Serializer):
    start = serializers.DateTimeField(help_text="Hour 0 of the slider: the departure time.")
    hours = serializers.IntegerField(help_text="Last hour index (48).")
    lon_step_deg = serializers.FloatField(
        help_text="Grid spacing in degrees of longitude; sets the heatmap radius."
    )
    points = HeatPointSerializer(many=True)


PLAN_EXAMPLE = OpenApiExample(
    "Chicago to Denver",
    request_only=True,
    value={
        "origin": {"label": "Chicago, Illinois", "lat": 41.8756, "lon": -87.6244},
        "destination": {"label": "Denver, Colorado", "lat": 39.7392, "lon": -104.9849},
        "departure": "2030-01-10T14:00:00Z",
        "load_lbs": 42000,
        "interval_miles": 25,
    },
    description="Replace `departure` with a time between now and 14 days ahead.",
)

HEATMAP_EXAMPLE = OpenApiExample(
    "One route line",
    request_only=True,
    value={
        "lines": [[[-87.6244, 41.8756], [-93.6091, 41.6005], [-104.9849, 39.7392]]],
        "departure": "2030-01-10T14:00:00Z",
        "load_lbs": 42000,
    },
    description="Replace `departure` with a time between now and 14 days ahead.",
)

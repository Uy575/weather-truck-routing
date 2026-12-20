"""Request validation. Responses are plain dicts built by the services."""

from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework import serializers

from .domain.geo import haversine_miles

INTERVAL_CHOICES = (10, 25, 50)
MAX_LOAD_LBS = 200_000
MIN_TRIP_MILES = 1.0


class PlaceSerializer(serializers.Serializer):
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)
    label = serializers.CharField(max_length=300, required=False, allow_blank=True)


def _validate_departure(value):
    now = timezone.now()
    if value < now - timedelta(hours=1):
        raise serializers.ValidationError("Departure time is in the past.")
    latest = now + timedelta(days=settings.MAX_DEPARTURE_DAYS_AHEAD)
    if value > latest:
        raise serializers.ValidationError(
            f"Forecasts only reach {settings.MAX_DEPARTURE_DAYS_AHEAD} days ahead. "
            "Choose an earlier departure."
        )
    return value


class PlanRequestSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.DateTimeField(validators=[_validate_departure])
    load_lbs = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LBS)
    interval_miles = serializers.ChoiceField(choices=INTERVAL_CHOICES)

    def validate(self, attrs):
        origin = (attrs["origin"]["lon"], attrs["origin"]["lat"])
        destination = (attrs["destination"]["lon"], attrs["destination"]["lat"])
        if haversine_miles(origin, destination) < MIN_TRIP_MILES:
            raise serializers.ValidationError(
                {"destination": "Origin and destination are the same place."}
            )
        return attrs


class HeatmapRequestSerializer(serializers.Serializer):
    # Each line is a list of [lon, lat] pairs: the thinned geometry of one route.
    lines = serializers.ListField(
        child=serializers.ListField(
            child=serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=2),
            min_length=2,
            max_length=500,
        ),
        min_length=1,
        max_length=5,
    )
    departure = serializers.DateTimeField(validators=[_validate_departure])
    load_lbs = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LBS)

    def validate_lines(self, lines):
        for line in lines:
            for lon, lat in line:
                if not (-180 <= lon <= 180 and -90 <= lat <= 90):
                    raise serializers.ValidationError("Coordinates must be [lon, lat] pairs.")
        return lines


class GeocodeQuerySerializer(serializers.Serializer):
    q = serializers.CharField(min_length=2, max_length=200)

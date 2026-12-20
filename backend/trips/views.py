from __future__ import annotations

from django.conf import settings
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.views import exception_handler as drf_exception_handler

from .schema import (
    HEATMAP_EXAMPLE,
    PLAN_EXAMPLE,
    ErrorSerializer,
    GeocodeResponseSerializer,
    HealthSerializer,
    HeatmapResponseSerializer,
    PlanResponseSerializer,
)
from .serializers import (
    GeocodeQuerySerializer,
    HeatmapRequestSerializer,
    PlanRequestSerializer,
)
from .services import clients
from .services.errors import NoRouteError, UpstreamError
from .services.heatmap import build_heatmap
from .services.planner import TripRequest, plan_trip

INVALID_INPUT = OpenApiResponse(
    OpenApiTypes.OBJECT, description="Invalid input: each field name mapped to its message."
)


def exception_handler(exc: Exception, context: dict) -> Response | None:
    """Maps service errors to JSON the frontend can show as-is."""
    if isinstance(exc, NoRouteError):
        return Response({"detail": str(exc)}, status=status.HTTP_422_UNPROCESSABLE_ENTITY)
    if isinstance(exc, UpstreamError):
        return Response(
            {"detail": exc.message, "service": exc.service}, status=status.HTTP_502_BAD_GATEWAY
        )
    return drf_exception_handler(exc, context)


class HealthView(APIView):
    throttle_classes: list = []

    @extend_schema(
        tags=["System"],
        summary="Liveness check",
        description="Returns ok when the API process is running. Calls no other service.",
        responses={200: HealthSerializer},
    )
    def get(self, request: Request) -> Response:
        return Response({"status": "ok"})


class GeocodeView(APIView):
    @extend_schema(
        tags=["Places"],
        summary="Search for a place",
        description=(
            "Address suggestions for the origin and destination fields. "
            "Calls **Photon** and caches each query for 24 hours."
        ),
        parameters=[GeocodeQuerySerializer],
        responses={200: GeocodeResponseSerializer, 400: INVALID_INPUT, 502: ErrorSerializer},
    )
    def get(self, request: Request) -> Response:
        query = GeocodeQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        return Response({"results": clients.geocoder().search(query.validated_data["q"])})


class PlanView(APIView):
    @extend_schema(
        tags=["Trip planning"],
        summary="Plan a trip: routes, checkpoints, risk and recommendation",
        description=(
            "1. Gets up to three routes from **OSRM** (cached for 6 hours).\n"
            "2. Places a checkpoint every `interval_miles` and computes the truck's ETA at each.\n"
            "3. Gets the forecast for every checkpoint from **Open-Meteo** in one batched "
            "request and reads it at the ETA.\n"
            "4. Classifies each checkpoint with the wind, rain, snow and load rules.\n"
            "5. Ranks the routes: fewest No Travel miles, then Severe, then High, then lowest "
            "average risk, then shortest travel time."
        ),
        request=PlanRequestSerializer,
        examples=[PLAN_EXAMPLE],
        responses={
            200: PlanResponseSerializer,
            400: INVALID_INPUT,
            422: ErrorSerializer,
            502: ErrorSerializer,
        },
    )
    def post(self, request: Request) -> Response:
        serializer = PlanRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        trip = TripRequest(
            origin=(data["origin"]["lon"], data["origin"]["lat"]),
            destination=(data["destination"]["lon"], data["destination"]["lat"]),
            departure=data["departure"],
            load_lbs=data["load_lbs"],
            interval_miles=int(data["interval_miles"]),
        )
        return Response(plan_trip(trip, clients.router(), clients.weather()))


class HeatmapView(APIView):
    @extend_schema(
        tags=["Trip planning"],
        summary="Weather heatmap for the trip corridor, hours 0-48",
        description=(
            "Builds a grid of at most 220 points within the corridor around the route lines, "
            "gets their forecast from **Open-Meteo**, and returns a 0-4 risk score per point "
            "for each of the 49 hours from departure. Send the `geometry` of each route from "
            "`/api/plan/` as `lines` (thinned to a few hundred points each)."
        ),
        request=HeatmapRequestSerializer,
        examples=[HEATMAP_EXAMPLE],
        responses={200: HeatmapResponseSerializer, 400: INVALID_INPUT, 502: ErrorSerializer},
    )
    def post(self, request: Request) -> Response:
        serializer = HeatmapRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        lines = [[(lon, lat) for lon, lat in line] for line in data["lines"]]
        return Response(
            build_heatmap(
                lines,
                data["departure"],
                data["load_lbs"],
                clients.weather(),
                hours=settings.HEATMAP_HOURS,
                max_points=settings.HEATMAP_MAX_POINTS,
            )
        )

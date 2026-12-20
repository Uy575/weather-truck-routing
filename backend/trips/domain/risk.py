"""Weather risk rules from the assessment brief.

Pure functions with no I/O, so every threshold can be unit-tested directly.

Boundary decisions (the brief's bands share their edges):
  * A value sitting on a shared edge takes the HIGHER band, e.g. rain of exactly
    0.25 in/hr is High, not Moderate. The safer reading wins.
  * The last band follows the brief's own operator: wind is No Travel at >= 55,
    rain and snow only when strictly > 1.00 and > 3.0.
  * Values are not rounded before classification: 34.6 mph is below 35, so it
    is Moderate.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum

HEAVY_LOAD_LBS = 30_000  # 45-54 mph wind above this weight -> No Travel
VERY_HEAVY_LOAD_LBS = 40_000  # 35-44 mph wind above this weight -> Severe


class RiskLevel(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def slug(self) -> str:
        return self.name.lower()


@dataclass(frozen=True)
class Band:
    """Lower bounds of the Moderate, High, Severe and No Travel bands."""

    moderate: float
    high: float
    severe: float
    no_travel: float
    no_travel_inclusive: bool

    def classify(self, value: float) -> RiskLevel:
        if value > self.no_travel or (self.no_travel_inclusive and value >= self.no_travel):
            return RiskLevel.NO_TRAVEL
        if value >= self.severe:
            return RiskLevel.SEVERE
        if value >= self.high:
            return RiskLevel.HIGH
        if value >= self.moderate:
            return RiskLevel.MODERATE
        return RiskLevel.LOW

    def score(self, value: float) -> float:
        """Continuous 0-4 version of `classify`, linear inside each band.

        Used only for drawing (the heatmap needs gradients inside a band);
        ranking and labels always use the discrete level.
        """
        bounds = (0.0, self.moderate, self.high, self.severe, self.no_travel)
        if value <= 0:
            return 0.0
        for index in range(4):
            low, high = bounds[index], bounds[index + 1]
            if value < high:
                return index + (value - low) / (high - low)
        return 4.0


WIND_MPH = Band(25, 35, 45, 55, no_travel_inclusive=True)
RAIN_IN_PER_HR = Band(0.10, 0.25, 0.50, 1.00, no_travel_inclusive=False)
SNOW_IN_PER_HR = Band(0.5, 1.0, 2.0, 3.0, no_travel_inclusive=False)


def classify_wind(wind_mph: float, load_lbs: float) -> RiskLevel:
    """Wind level after the load rules. Load weight only ever raises the level."""
    level = WIND_MPH.classify(wind_mph)
    if level is RiskLevel.SEVERE and load_lbs > HEAVY_LOAD_LBS:
        return RiskLevel.NO_TRAVEL
    if level is RiskLevel.HIGH and load_lbs > VERY_HEAVY_LOAD_LBS:
        return RiskLevel.SEVERE
    return level


def classify_rain(rain_in_per_hr: float) -> RiskLevel:
    return RAIN_IN_PER_HR.classify(rain_in_per_hr)


def classify_snow(snow_in_per_hr: float) -> RiskLevel:
    return SNOW_IN_PER_HR.classify(snow_in_per_hr)


@dataclass(frozen=True)
class Assessment:
    """Risk at one place and time. `level` is the worst of the three conditions."""

    level: RiskLevel
    wind_level: RiskLevel
    rain_level: RiskLevel
    snow_level: RiskLevel
    drivers: tuple[str, ...]  # conditions responsible for `level`; empty when Low
    wind_score: float
    rain_score: float
    snow_score: float

    @property
    def score(self) -> float:
        return max(self.wind_score, self.rain_score, self.snow_score)


def assess(
    wind_mph: float, rain_in_per_hr: float, snow_in_per_hr: float, load_lbs: float
) -> Assessment:
    wind_level = classify_wind(wind_mph, load_lbs)
    rain_level = classify_rain(rain_in_per_hr)
    snow_level = classify_snow(snow_in_per_hr)
    level = max(wind_level, rain_level, snow_level)

    by_condition = {"wind": wind_level, "rain": rain_level, "snow": snow_level}
    drivers = tuple(
        name for name, value in by_condition.items() if value is level and level > RiskLevel.LOW
    )

    # A load rule lifts the wind a whole band; lift its score by the same amount.
    load_bump = wind_level - WIND_MPH.classify(wind_mph)
    return Assessment(
        level=level,
        wind_level=wind_level,
        rain_level=rain_level,
        snow_level=snow_level,
        drivers=drivers,
        wind_score=min(4.0, WIND_MPH.score(wind_mph) + load_bump),
        rain_score=RAIN_IN_PER_HR.score(rain_in_per_hr),
        snow_score=SNOW_IN_PER_HR.score(snow_in_per_hr),
    )

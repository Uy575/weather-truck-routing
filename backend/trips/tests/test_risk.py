import pytest

from trips.domain.risk import (
    RAIN_IN_PER_HR,
    WIND_MPH,
    RiskLevel,
    assess,
    classify_rain,
    classify_snow,
    classify_wind,
)

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = RiskLevel

LIGHT_LOAD = 10_000


@pytest.mark.parametrize(
    ("mph", "expected"),
    [
        (0, LOW),
        (24.9, LOW),
        (25, MODERATE),
        (34, MODERATE),
        (34.6, MODERATE),  # in the gap between the 25-34 and 35-44 bands: still below 35
        (35, HIGH),
        (44.9, HIGH),
        (45, SEVERE),
        (54.9, SEVERE),
        (55, NO_TRAVEL),  # ">= 55"
        (80, NO_TRAVEL),
    ],
)
def test_wind_thresholds_without_load_rules(mph, expected):
    assert classify_wind(mph, LIGHT_LOAD) is expected


@pytest.mark.parametrize(
    ("inches", "expected"),
    [
        (0, LOW),
        (0.09, LOW),
        (0.10, MODERATE),
        (0.249, MODERATE),
        (0.25, HIGH),  # shared edge takes the higher band
        (0.499, HIGH),
        (0.50, SEVERE),
        (1.00, SEVERE),  # No Travel is strictly "> 1.00"
        (1.001, NO_TRAVEL),
    ],
)
def test_rain_thresholds(inches, expected):
    assert classify_rain(inches) is expected


@pytest.mark.parametrize(
    ("inches", "expected"),
    [
        (0, LOW),
        (0.49, LOW),
        (0.5, MODERATE),
        (0.99, MODERATE),
        (1.0, HIGH),
        (1.99, HIGH),
        (2.0, SEVERE),
        (3.0, SEVERE),  # No Travel is strictly "> 3.0"
        (3.01, NO_TRAVEL),
    ],
)
def test_snow_thresholds(inches, expected):
    assert classify_snow(inches) is expected


@pytest.mark.parametrize(
    ("mph", "load_lbs", "expected"),
    [
        # >= 55 mph -> No Travel for any load
        (55, 0, NO_TRAVEL),
        (60, 80_000, NO_TRAVEL),
        # 45-54 mph + > 30,000 lb -> No Travel
        (45, 30_000, SEVERE),  # exactly 30,000 is not "over"
        (45, 30_001, NO_TRAVEL),
        (54.9, 45_000, NO_TRAVEL),
        # 35-44 mph + > 40,000 lb -> Severe
        (35, 40_000, HIGH),  # exactly 40,000 is not "over"
        (35, 40_001, SEVERE),
        (44.9, 35_000, HIGH),  # over 30,000 but not over 40,000: no rule applies
        # Load never changes the lower bands
        (30, 80_000, MODERATE),
        (10, 80_000, LOW),
    ],
)
def test_load_rules(mph, load_lbs, expected):
    assert classify_wind(mph, load_lbs) is expected


def test_checkpoint_level_is_the_worst_condition():
    result = assess(wind_mph=30, rain_in_per_hr=0.6, snow_in_per_hr=0.0, load_lbs=LIGHT_LOAD)
    assert result.level is SEVERE
    assert (result.wind_level, result.rain_level, result.snow_level) == (MODERATE, SEVERE, LOW)
    assert result.drivers == ("rain",)


def test_drivers_lists_every_condition_at_the_worst_level():
    result = assess(wind_mph=36, rain_in_per_hr=0.3, snow_in_per_hr=0.0, load_lbs=LIGHT_LOAD)
    assert result.level is HIGH
    assert result.drivers == ("wind", "rain")


def test_calm_weather_has_no_drivers():
    result = assess(wind_mph=5, rain_in_per_hr=0, snow_in_per_hr=0, load_lbs=80_000)
    assert result.level is LOW
    assert result.drivers == ()


def test_load_rule_can_decide_the_checkpoint_level():
    light = assess(wind_mph=40, rain_in_per_hr=0, snow_in_per_hr=0, load_lbs=20_000)
    heavy = assess(wind_mph=40, rain_in_per_hr=0, snow_in_per_hr=0, load_lbs=45_000)
    assert light.level is HIGH
    assert heavy.level is SEVERE
    assert heavy.wind_score == pytest.approx(light.wind_score + 1)


@pytest.mark.parametrize(
    ("band", "value", "expected"),
    [
        (WIND_MPH, 0, 0.0),
        (WIND_MPH, 12.5, 0.5),
        (WIND_MPH, 25, 1.0),
        (WIND_MPH, 40, 2.5),
        (WIND_MPH, 55, 4.0),
        (WIND_MPH, 90, 4.0),
        (RAIN_IN_PER_HR, 0.75, 3.5),
        (RAIN_IN_PER_HR, -1, 0.0),
    ],
)
def test_continuous_score_matches_band_edges(band, value, expected):
    assert band.score(value) == pytest.approx(expected)


@pytest.mark.parametrize("value", [0, 5, 24.9, 25, 34.9, 35, 44.9, 45, 54.9])
def test_score_floor_agrees_with_the_discrete_level(value):
    assert int(WIND_MPH.score(value)) == WIND_MPH.classify(value)

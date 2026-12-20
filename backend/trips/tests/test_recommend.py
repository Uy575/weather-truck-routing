import pytest

from trips.domain.recommend import RouteScore, rank_routes
from trips.domain.risk import RiskLevel

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = RiskLevel


def score(route_id, hours, **miles):
    by_level = {RiskLevel[name.upper()]: value for name, value in miles.items()}
    return RouteScore(route_id, hours * 3600, by_level)


def test_fewest_severe_miles_wins_even_when_slower_and_riskier_on_average():
    ranking = rank_routes(
        [
            score("fast", 5, low=90, severe=10),
            score("slow", 9, moderate=60, high=40),
        ]
    )
    assert ranking.recommended == "slow"
    assert "Severe miles" in ranking.reason
    assert "0.0 mi vs 10.0 mi" in ranking.reason


def test_high_miles_break_a_severe_tie():
    ranking = rank_routes(
        [
            score("a", 5, low=80, high=20, severe=5),
            score("b", 6, low=90, high=10, severe=5),
        ]
    )
    assert ranking.recommended == "b"
    assert "High miles" in ranking.reason


def test_average_risk_breaks_a_severe_and_high_tie():
    ranking = rank_routes(
        [
            score("a", 5, low=40, moderate=60),
            score("b", 6, low=90, moderate=10),
        ]
    )
    assert ranking.recommended == "b"
    assert "average risk" in ranking.reason


def test_travel_time_is_the_last_tie_breaker():
    ranking = rank_routes(
        [
            score("slow", 6, low=100),
            score("fast", 5, low=100),
            score("slowest", 7, low=100),
        ]
    )
    assert ranking.order == ["fast", "slow", "slowest"]
    assert "travel time" in ranking.reason
    assert "5h 00m vs 6h 00m" in ranking.reason


def test_no_travel_miles_outrank_everything_else():
    ranking = rank_routes(
        [
            score("blocked", 4, low=95, no_travel=5),
            score("rough", 8, severe=60, high=40),
        ]
    )
    assert ranking.recommended == "rough"
    assert "No Travel miles" in ranking.reason


def test_average_risk_is_distance_weighted():
    route = score("a", 1, low=50, severe=50)
    assert route.average_risk == pytest.approx(1.5)


def test_average_risk_ignores_miles_without_a_forecast():
    route = RouteScore("a", 3600, {LOW: 10, HIGH: 10}, unknown_miles=500)
    assert route.average_risk == pytest.approx(1.0)


def test_tiny_differences_do_not_decide_the_ranking():
    # 0.04 mi of Severe rounds to nothing, so the faster route should still win.
    ranking = rank_routes(
        [
            score("slow", 6, low=100),
            score("fast", 5, low=99.96, severe=0.04),
        ]
    )
    assert ranking.recommended == "fast"


def test_full_tie_keeps_the_routing_api_order():
    ranking = rank_routes([score("first", 5, low=100), score("second", 5, low=100)])
    assert ranking.order == ["first", "second"]


def test_single_route():
    ranking = rank_routes([score("only", 5, low=100)])
    assert ranking.recommended == "only"


def test_no_routes_is_an_error():
    with pytest.raises(ValueError):
        rank_routes([])


def test_a_longer_route_does_not_win_by_diluting_the_same_bad_miles():
    # Both routes cross the same 20 Moderate miles. The detour's average is a
    # little lower only because it adds calm miles, so travel time decides.
    ranking = rank_routes(
        [
            score("direct", 6, low=260, moderate=20),
            score("detour", 7.5, low=300, moderate=20),
        ]
    )
    assert ranking.recommended == "direct"
    assert "travel time" in ranking.reason

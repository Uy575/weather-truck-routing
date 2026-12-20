"""Route recommendation.

The brief's preference order is applied lexicographically: a later criterion
only matters when every earlier one is tied.

  1. Fewest Severe miles
  2. Fewest High miles
  3. Lowest average risk
  4. Shortest travel time

The brief does not rank No Travel. A route the truck must not drive cannot be
"safest", so No Travel miles are compared first, ahead of Severe.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from .risk import RiskLevel


@dataclass(frozen=True)
class RouteScore:
    route_id: str
    duration_seconds: float
    miles_by_level: dict[RiskLevel, float] = field(default_factory=dict)
    unknown_miles: float = 0.0  # road with no forecast available at the ETA

    def miles(self, level: RiskLevel) -> float:
        return self.miles_by_level.get(level, 0.0)

    @property
    def known_miles(self) -> float:
        return sum(self.miles_by_level.values())

    @property
    def average_risk(self) -> float:
        """Distance-weighted mean level (Low=0 ... No Travel=4) over forecast miles."""
        if self.known_miles <= 0:
            return 0.0
        weighted = sum(level * miles for level, miles in self.miles_by_level.items())
        return weighted / self.known_miles

    @property
    def sort_key(self) -> tuple[float, float, float, float, float]:
        # Each value is rounded so that a difference too small to matter never
        # decides the ranking: under 0.05 mi of a risk level, under 0.05 of
        # average risk, or under a minute. The average-risk tolerance matters
        # most: with identical bad-weather miles, a longer route has a slightly
        # LOWER average only because it adds calm miles, and should not win for it.
        return (
            round(self.miles(RiskLevel.NO_TRAVEL), 1),
            round(self.miles(RiskLevel.SEVERE), 1),
            round(self.miles(RiskLevel.HIGH), 1),
            round(self.average_risk, 1),
            round(self.duration_seconds / 60),
        )


@dataclass(frozen=True)
class Ranking:
    order: list[str]  # route ids, best first
    reason: str  # why the first route beat the second

    @property
    def recommended(self) -> str:
        return self.order[0]


_CRITERIA = ("No Travel miles", "Severe miles", "High miles", "average risk", "travel time")


def _format(index: int, value: float) -> str:
    if index <= 2:
        return f"{value:.1f} mi"
    if index == 3:
        return f"{value:.2f}"
    hours, minutes = divmod(int(value), 60)
    return f"{hours}h {minutes:02d}m"


def rank_routes(scores: list[RouteScore]) -> Ranking:
    if not scores:
        raise ValueError("No routes to rank")
    # sorted() is stable, so routes tied on every criterion keep the routing
    # API's own order (its preferred route first).
    ordered = sorted(scores, key=lambda score: score.sort_key)
    order = [score.route_id for score in ordered]
    if len(ordered) == 1:
        return Ranking(order, "Only one route is available for this trip.")

    best, runner_up = ordered[0].sort_key, ordered[1].sort_key
    for index, (mine, theirs) in enumerate(zip(best, runner_up, strict=True)):
        if mine != theirs:
            name = _CRITERIA[index]
            comparative = "Lowest" if index == 3 else "Shortest" if index == 4 else "Fewest"
            tied = ", ".join(_CRITERIA[:index])
            prefix = f"Tied on {tied}; " if index > 0 else ""
            reason = (
                f"{prefix}{comparative.lower() if prefix else comparative} {name} "
                f"({_format(index, mine)} vs {_format(index, theirs)} on the next best route)."
            )
            return Ranking(order, reason)
    return Ranking(order, "All routes are tied on risk and time; the routing API's first is kept.")

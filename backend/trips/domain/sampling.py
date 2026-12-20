"""Route geometry with distance and time along it, and checkpoint placement."""

from __future__ import annotations

from bisect import bisect_right
from dataclasses import dataclass
from itertools import accumulate

from .geo import Coord, lerp_coord


@dataclass(frozen=True)
class RoutePath:
    """A polyline that knows the miles and seconds travelled at every vertex."""

    coords: list[Coord]
    cum_miles: list[float]
    cum_seconds: list[float]

    @classmethod
    def from_segments(
        cls, coords: list[Coord], segment_miles: list[float], segment_seconds: list[float]
    ) -> RoutePath:
        if len(coords) < 2:
            raise ValueError("A route needs at least two points")
        if not (len(segment_miles) == len(segment_seconds) == len(coords) - 1):
            raise ValueError("Segment arrays must have one entry per pair of points")
        return cls(
            coords=list(coords),
            cum_miles=list(accumulate(segment_miles, initial=0.0)),
            cum_seconds=list(accumulate(segment_seconds, initial=0.0)),
        )

    @property
    def total_miles(self) -> float:
        return self.cum_miles[-1]

    @property
    def total_seconds(self) -> float:
        return self.cum_seconds[-1]

    def locate(self, mile: float) -> tuple[Coord, float]:
        """Position and elapsed seconds after driving `mile` miles."""
        mile = min(max(mile, 0.0), self.total_miles)
        index = min(bisect_right(self.cum_miles, mile) - 1, len(self.coords) - 2)
        span = self.cum_miles[index + 1] - self.cum_miles[index]
        t = 0.0 if span <= 0 else (mile - self.cum_miles[index]) / span
        coord = lerp_coord(self.coords[index], self.coords[index + 1], t)
        seconds = self.cum_seconds[index] + t * (
            self.cum_seconds[index + 1] - self.cum_seconds[index]
        )
        return coord, seconds

    def slice(self, start_mile: float, end_mile: float) -> list[Coord]:
        """The part of the line between two mile marks, with exact end points."""
        start, _ = self.locate(start_mile)
        end, _ = self.locate(end_mile)
        inner = [
            coord
            for coord, mile in zip(self.coords, self.cum_miles, strict=True)
            if start_mile < mile < end_mile
        ]
        return [start, *inner, end]

    def section(self, start_mile: float, end_mile: float) -> RoutePath:
        """The route between two mile marks as its own path, starting from zero."""
        (_, start_seconds), (_, end_seconds) = self.locate(start_mile), self.locate(end_mile)
        coords = self.slice(start_mile, end_mile)
        inner = [
            (mile - start_mile, seconds - start_seconds)
            for mile, seconds in zip(self.cum_miles, self.cum_seconds, strict=True)
            if start_mile < mile < end_mile
        ]
        marks = [(0.0, 0.0), *inner, (end_mile - start_mile, end_seconds - start_seconds)]
        return RoutePath(coords, [m for m, _ in marks], [s for _, s in marks])

    def joined(self, other: RoutePath) -> RoutePath:
        """This path followed by `other`, which must start where this one ends."""
        return RoutePath(
            coords=[*self.coords, *other.coords[1:]],
            cum_miles=[*self.cum_miles, *(self.total_miles + m for m in other.cum_miles[1:])],
            cum_seconds=[
                *self.cum_seconds,
                *(self.total_seconds + s for s in other.cum_seconds[1:]),
            ],
        )

    def decimated(self, min_gap_miles: float) -> RoutePath:
        """Drop vertices closer than `min_gap_miles` to the previous kept one.

        Cumulative miles and seconds are carried over from the full-resolution
        line, so ETAs are unaffected; only the drawn shape gets lighter.
        """
        keep = [0]
        for index in range(1, len(self.coords) - 1):
            if self.cum_miles[index] - self.cum_miles[keep[-1]] >= min_gap_miles:
                keep.append(index)
        keep.append(len(self.coords) - 1)
        return RoutePath(
            coords=[self.coords[i] for i in keep],
            cum_miles=[self.cum_miles[i] for i in keep],
            cum_seconds=[self.cum_seconds[i] for i in keep],
        )


def checkpoint_miles(total_miles: float, interval_miles: float) -> list[float]:
    """Mile marks to sample: the origin, every `interval_miles`, and the destination."""
    if interval_miles <= 0:
        raise ValueError("interval_miles must be positive")
    marks = [0.0]
    step = 1
    while step * interval_miles < total_miles - 1e-6:
        marks.append(step * interval_miles)
        step += 1
    if total_miles > 0:
        marks.append(total_miles)
    return marks


def coverage_spans(marks: list[float], total_miles: float) -> list[tuple[float, float]]:
    """The stretch of road each checkpoint stands for.

    Weather is sampled at points but routes are compared in miles, so each
    checkpoint covers the road halfway back to the previous checkpoint and
    halfway on to the next. The spans tile the route with no gaps or overlaps.
    """
    spans = []
    for index, mark in enumerate(marks):
        start = 0.0 if index == 0 else (marks[index - 1] + mark) / 2
        end = total_miles if index == len(marks) - 1 else (mark + marks[index + 1]) / 2
        spans.append((start, end))
    return spans

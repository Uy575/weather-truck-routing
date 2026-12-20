import pytest

from trips.domain.sampling import RoutePath, checkpoint_miles, coverage_spans


def straight_path(miles_per_segment=(10, 10, 10), seconds_per_segment=(600, 1200, 600)):
    coords = [(float(i), 0.0) for i in range(len(miles_per_segment) + 1)]
    return RoutePath.from_segments(coords, list(miles_per_segment), list(seconds_per_segment))


def test_checkpoints_include_origin_every_interval_and_destination():
    assert checkpoint_miles(60, 25) == [0, 25, 50, 60]


def test_no_duplicate_checkpoint_when_trip_is_an_exact_multiple():
    assert checkpoint_miles(50, 25) == [0, 25, 50]


def test_trip_shorter_than_the_interval_still_samples_both_ends():
    assert checkpoint_miles(7.5, 50) == [0, 7.5]


def test_interval_must_be_positive():
    with pytest.raises(ValueError):
        checkpoint_miles(100, 0)


def test_coverage_spans_tile_the_route_exactly():
    marks = checkpoint_miles(60, 25)
    spans = coverage_spans(marks, 60)
    assert spans == [(0, 12.5), (12.5, 37.5), (37.5, 55), (55, 60)]
    assert sum(end - start for start, end in spans) == pytest.approx(60)
    for (_, end), (start, _) in zip(spans, spans[1:], strict=False):
        assert end == start


def test_locate_interpolates_position_and_time():
    path = straight_path()
    coord, seconds = path.locate(15)  # halfway through the slower middle segment
    assert coord == pytest.approx((1.5, 0.0))
    assert seconds == pytest.approx(600 + 600)


def test_locate_clamps_to_the_route_ends():
    path = straight_path()
    assert path.locate(-5) == ((0.0, 0.0), 0.0)
    coord, seconds = path.locate(999)
    assert coord == pytest.approx((3.0, 0.0))
    assert seconds == pytest.approx(2400)


def test_slice_has_exact_end_points_and_inner_vertices():
    path = straight_path()
    assert path.slice(5, 25) == [
        pytest.approx((0.5, 0.0)),
        (1.0, 0.0),
        (2.0, 0.0),
        pytest.approx((2.5, 0.0)),
    ]


def test_decimation_keeps_ends_and_exact_times():
    path = straight_path((1, 1, 1, 1, 1, 1), (60, 60, 60, 60, 60, 60))
    thin = path.decimated(min_gap_miles=2)
    assert thin.coords[0] == path.coords[0]
    assert thin.coords[-1] == path.coords[-1]
    assert thin.cum_miles == [0, 2, 4, 6]
    assert thin.cum_seconds == [0, 120, 240, 360]
    assert thin.total_seconds == path.total_seconds


def test_segment_arrays_must_match_the_points():
    with pytest.raises(ValueError):
        RoutePath.from_segments([(0, 0), (1, 0)], [1, 2], [60, 60])


def test_section_is_rebased_to_zero_and_keeps_exact_times():
    part = straight_path().section(5, 25)
    assert part.cum_miles == pytest.approx([0, 5, 15, 20])
    assert part.cum_seconds == pytest.approx([0, 300, 1500, 1800])
    assert part.coords[0] == pytest.approx((0.5, 0.0))


def test_joining_two_sections_rebuilds_the_route():
    path = straight_path()
    rebuilt = path.section(0, 12).joined(path.section(12, 30))
    assert rebuilt.total_miles == pytest.approx(path.total_miles)
    assert rebuilt.total_seconds == pytest.approx(path.total_seconds)
    coord, seconds = rebuilt.locate(15)
    assert coord == pytest.approx((1.5, 0.0))
    assert seconds == pytest.approx(1200)

import json
from pathlib import Path

import pytest

from day.resorts import bbox_of, centroid, guess_resort, load_resorts
from tools.day_resorts import _mean, resort_points

REPO = Path(__file__).resolve().parent.parent
RES = [("A", 47.0, 12.0), ("B", 47.1, 12.0)]


def test_nearest_within_radius():
    assert guess_resort([(47.01, 12.0, 0, 0)] * 3, RES) == "A"
    assert guess_resort([(47.09, 12.0)], RES) == "B"
    assert guess_resort([(47.3, 12.5)], RES) is None
    assert guess_resort([], RES) is None


def test_long_tracks_are_sampled():
    pts = [(47.0 + (i % 2) * 0.02, 12.0) for i in range(10_000)]
    assert centroid(pts) == pytest.approx((47.01, 12.0), abs=1e-4)


def test_sampling_uses_evenly_spaced_indices_with_both_endpoints():
    pts = [(float(i), 0.0) for i in range(1001)]
    lat, _ = centroid(pts)
    want = sum(round(k * 1000 / 499) for k in range(500)) / 500
    assert lat == pytest.approx(want)
    assert centroid([(1.0, 2.0)]) == (1.0, 2.0)
    assert centroid(iter([(1.0, 2.0), (3.0, 4.0)])) == (2.0, 3.0)
    assert centroid([]) is None


def test_load_resorts_missing_file_prints_one_line(tmp_path, capsys):
    assert load_resorts(tmp_path / "nope.json") == []
    err = capsys.readouterr().err
    assert len(err.strip().splitlines()) == 1


def test_bbox_of():
    assert bbox_of([[(47.0, 12.0)], [(47.5, 11.5), (46.9, 12.2)]]) == [11.5, 46.9, 12.2, 47.5]
    assert bbox_of([]) is None


def test_resort_points_from_points_polygons_and_duplicates():
    gj = {"features": [
        {"properties": {"name": "P"}, "geometry": {"type": "Point", "coordinates": [12.0, 47.0]}},
        {"properties": {"name": "P"}, "geometry": {"type": "Point", "coordinates": [12.0, 47.0]}},
        {"properties": {"name": "Q"}, "geometry": {"type": "Polygon",
            "coordinates": [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]]}},
        {"properties": {"name": ""}, "geometry": {"type": "Point", "coordinates": [1, 1]}}]}
    assert resort_points(gj) == [["P", 47.0, 12.0], ["Q", 1.0, 1.0]]


def test_multipolygon_uses_the_polygon_with_most_vertices():
    small = [[[0, 0], [1, 0], [1, 1], [0, 0]]]
    big = [[[10, 10], [14, 10], [14, 14], [10, 14], [10, 10]]]
    gj = {"features": [{"properties": {"name": "M"},
                        "geometry": {"type": "MultiPolygon", "coordinates": [small, big]}}]}
    assert resort_points(gj) == [["M", 12.0, 12.0]]


def test_committed_file_matches_the_ski_areas():
    gj = json.loads((REPO / "json/ski_areas/ski_areas.geojson").read_text())
    assert [list(r) for r in load_resorts()] == resort_points(gj)
    assert any(r[0] == "Silvretta Arena Ischgl/Samnaun" for r in load_resorts())


def test_averages_are_exact_on_every_python_version():
    # sum() is compensated from Python 3.12 on; CI runs 3.11. Exact sums keep
    # the committed resorts.json identical whichever version wrote it.
    assert centroid([(0.1, 0.1)] * 10) == (0.1, 0.1)
    assert _mean([[0.1, 0.1]] * 10) == (0.1, 0.1)

import numpy as np

from tools.surface.area import Area, to_xy
from tools.surface.profiles import SAMPLE_M, merge_profiles, run_profiles, sample_along
from tools.surface.shape import Shaped


def _area():
    return Area('t', 10.0, 47.0, np.array([[0.0, 0.0], [100.0, 100.0]]), None, None, None, None, None)


def _line(a, x0, x1, y=50.0):
    lon0 = a.lon0 + x0 / (111320.0 * np.cos(np.radians(a.lat0)))
    lon1 = a.lon0 + x1 / (111320.0 * np.cos(np.radians(a.lat0)))
    lat = a.lat0 + y / 111320.0
    return [[lon0, lat], [lon1, lat]]


def test_sample_along_every_ten_metres_and_the_end():
    a = _area()
    pts = sample_along(_line(a, 0.0, 95.0))
    assert SAMPLE_M == 10.0 and pts.shape == (11, 2)
    xy = to_xy(a, pts[:, 0], pts[:, 1])
    assert np.allclose(xy[:, 0], [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95], atol=0.5)


def test_sample_along_exact_multiple_has_no_duplicate_end():
    a = _area()
    assert len(sample_along(_line(a, 0.0, 90.0))) == 10


def _shaped():
    mask = np.zeros((40, 40), bool)
    mask[:, :20] = True
    return Shaped(mask, np.zeros((40, 40)), np.full((40, 40), 0.2004), np.zeros((40, 40)),
                  np.zeros((40, 40)), np.zeros((40, 40), bool), np.zeros((40, 40), bool),
                  x0=0.0, y0=0.0, cell=3.0)


def test_profile_reads_steepness_where_masked_else_none():
    a = _area()
    feats = [{'type': 'Feature', 'properties': {'id': 'p1'},
              'geometry': {'type': 'LineString', 'coordinates': _line(a, 5.0, 115.0)}},
             {'type': 'Feature', 'properties': {'id': 'pt'}, 'geometry': {'type': 'Point', 'coordinates': [10, 47]}}]
    prof = run_profiles(a, _shaped(), feats)
    assert set(prof) == {'p1'}
    p = prof['p1']
    assert len(p) == len(sample_along(feats[0]['geometry']['coordinates']))
    assert p[0] == 20.0 and p[1] == 20.0          # x = 5, 15 m: left half (cells 0..19 = 0..60 m)
    assert p[-1] is None and p[-2] is None        # x = 105, 115 m: right half / off grid
    assert p[8] is None                           # x = 85 m


def test_merge_fills_nones_and_keeps_values():
    into = {'a': [1.0, None, None], 'b': [None]}
    merge_profiles(into, {'a': [9.0, 2.0, None], 'c': [3.0]})
    assert into == {'a': [1.0, 2.0, None], 'b': [None], 'c': [3.0]}


def test_climbs_profile_as_negative_percents():
    a = _area()
    sh = _shaped()
    sh.steep[:] = -0.007
    feats = [{'type': 'Feature', 'properties': {'id': 'p1'},
              'geometry': {'type': 'LineString', 'coordinates': _line(a, 5.0, 55.0)}}]
    assert set(run_profiles(a, sh, feats)['p1']) == {-0.7}

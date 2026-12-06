import numpy as np

from tools.surface.area import Points, split_areas, to_lonlat, to_xy
from tools.tilemath import load_config

CFG = load_config()['surface']


def points_at(centres, passes=3, n=20, step_m=14.0, start_id=0):
    d, lon, lat = [], [], []
    pid = start_id
    for clat, clon in centres:
        for k in range(passes):
            for i in range(n):
                d.append(pid)
                lat.append(clat - i * step_m / 110540.0)
                lon.append(clon + k * 0.0002)
            pid += 1
    m = len(d)
    return Points(np.array(d, np.int64), np.array(lon), np.array(lat),
                  np.linspace(2000, 1800, m), np.full(m, np.nan))


def test_two_resorts_far_apart_are_two_areas():
    areas = split_areas(points_at([(47.20, 12.69), (47.39, 13.68)]), CFG)
    assert len(areas) == 2 and all(len(set(a.pass_id)) == 3 for a in areas)


def test_short_passes_are_dropped():
    p = points_at([(47.2, 12.69)], passes=2, n=20)
    short = points_at([(47.2, 12.6903)], passes=1, n=11, start_id=9)
    q = Points(*(np.concatenate([getattr(p, f), getattr(short, f)]) for f in ('d', 'lon', 'lat', 'ele', 't')))
    (a,) = split_areas(q, CFG)
    assert set(a.pass_id) == {0, 1}


def test_projection_roundtrip_within_a_centimetre():
    (a,) = split_areas(points_at([(47.2, 12.69)]), CFG)
    lon, lat = a.lon0 + 5000 / (111320 * np.cos(np.radians(a.lat0))), a.lat0 + 5000 / 110540
    xy = to_xy(a, lon, lat)
    lo, la = to_lonlat(a, xy[0], xy[1])
    assert abs(lo - lon) * 111320 < 0.01 and abs(la - lat) * 110540 < 0.01


def test_heading_and_along_on_a_straight_pass():
    p = points_at([(47.2, 12.69)], passes=1, n=20)
    (a,) = split_areas(p, CFG)
    assert np.allclose(a.heading, [0, -1], atol=1e-6)
    assert np.allclose(a.along, np.arange(20) * 14.0, atol=0.05)


def test_area_key_is_stable_when_points_change_inside_the_same_cells():
    p = points_at([(47.2, 12.69)])
    (a,) = split_areas(p, CFG)
    p2 = Points(p.d, p.lon + 1e-6, p.lat + 1e-6, p.ele, p.t)
    (b,) = split_areas(p2, CFG)
    assert a.key == b.key and len(a.key) == 10

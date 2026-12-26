import json

import pytest

from tools import huts as ht
from tools.huts import Hut, along, beside_slopes, huts_of, load_huts, once, save_huts, write_huts

M = 1 / ht.M_PER_DEG  # degrees of latitude
RUN = [[12.0, 47.0, 1800], [12.0, 47.0 + 1000 * M, 1600]]


def east(metres, north=500):
    """(lon, lat) so far east of RUN, which goes north from 47, 12."""
    return 12.0 + metres * M / 0.682, 47.0 + north * M


def poi(kind, x, y, name=None):
    return {'geometry': {'type': 'Point', 'coordinates': [x, y]}, 'properties': {'kind': kind, **({'name': name} if name else {})}}


def test_a_line_is_measured_between_its_corners_too():
    points = list(along(RUN))
    assert points[0] == (12.0, 47.0) and points[-1] == (12.0, RUN[-1][1])
    assert max(b[1] - a[1] for a, b in zip(points, points[1:])) <= ht.STEP_M * M * 1.001


def test_beside_a_run():
    near = beside_slopes([RUN], [])
    assert east(100) in near and east(-100) in near
    assert east(140) not in near
    assert east(0, north=1100) in near and east(0, north=1140) not in near


def test_a_lift_counts_at_its_ends_only():
    near = beside_slopes([], [RUN])
    assert east(80, north=0) in near and east(80, north=1000) in near
    assert east(0, north=500) not in near


@pytest.mark.parametrize('lat', [35.0, 47.0, 70.0])
def test_the_cells_miss_nothing_within_reach(lat):
    near = ht.Near()
    for i in range(50):  # wherever in its cell the point lies
        lon = 12.0 + i * 0.00037
        near.add(lon, lat + i * 0.00029, ht.RUN_M)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            k = 0.97 * ht.RUN_M * M
            assert (lon + dx * k / ht.math.cos(ht.math.radians(lat)), lat + i * 0.00029 + dy * k) in near


def test_the_tiles_hold_all_that_is_in_reach():
    near = beside_slopes([RUN], [])
    for at in (east(115), east(-115), east(0, north=-115), east(0, north=1115)):
        assert ht.tile_of(*at, ht.ZOOM) in near.tiles()


def test_the_places_of_a_tile():
    x, y = ht.tile_of(12.64, 47.375, 15)
    got = huts_of([poi('restaurant', 2048, 2048, ' Alte \n Schmiede '), poi('toilets', 0, 0), poi('pub', 1, 1, 'Bar'), poi('alpine_hut', 5, 5, 'Hütte'),
                   poi('hotel', 10, 10, 'Hotel'), poi('restaurant', -3, 10, 'in the next tile'), poi('restaurant', 10, 4096, 'below')], x, y, 15)
    assert [(h.kind, h.name) for h in got] == [('r', 'Alte Schmiede'), ('t', ''), ('b', 'Bar'), ('r', 'Hütte')]
    assert ht.tile_of(got[0].lon, got[0].lat, 15) == (x, y)


def test_one_place_mapped_twice_is_there_once():
    a = Hut(47.0, 12.0, 'r', 'Alm')
    assert once([a, a._replace(lat=47.0 + 30 * M)]) == [a]
    others = [a._replace(lat=47.0 + 60 * M), a._replace(name='Hütte'), a._replace(kind='b')]
    assert len(once([a, *others])) == 4


def test_the_list_is_read_back_and_does_not_depend_on_the_order(tmp_path):
    huts = [Hut(47.1, 12.0, 't', ''), Hut(46.5, 11.0, 'r', 'Baita "Ütia"')]
    save_huts(huts, tmp_path / 'a')
    save_huts(huts[::-1], tmp_path / 'b')
    assert (tmp_path / 'a').read_bytes() == (tmp_path / 'b').read_bytes()
    assert load_huts(tmp_path / 'a') == huts[::-1]


def test_the_file_for_the_app(tmp_path):
    out = write_huts(tmp_path / 'huts.json', [Hut(47.1, 12.0, 't', ''), Hut(46.5, 11.0, 'r', 'Baita')])
    assert json.loads(out.read_text(encoding='utf-8')) == {'format': 1, 'huts': [[46.5, 11.0, 'r', 'Baita'], [47.1, 12.0, 't']]}


def test_the_list_in_the_repository():
    huts = load_huts()
    assert len(huts) > 5000 and {h.kind for h in huts} == set(ht.KINDS.values())
    assert all(-25 < h.lon < 45 and 34 < h.lat < 72 and len(h.name) <= ht.MAX_NAME for h in huts)
    assert any(h.name == 'Krefelder Hütte' and abs(h.lat - 47.2) < 0.05 for h in huts)  # on the Kitzsteinhorn

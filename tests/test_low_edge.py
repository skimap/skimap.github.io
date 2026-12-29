import json
import math

import numpy as np
import pytest
from shapely.geometry import MultiPolygon, Polygon, mapping

from tools.low_edge import M_PER_DEG, add_low_edges, low_edge
from tools.stage_cache import sources_of

LON, LAT = 12.69, 47.2
SCALE = (M_PER_DEG * math.cos(math.radians(LAT)), M_PER_DEG)


def lonlat(*m):
    return [[LON + e / SCALE[0], LAT + n / SCALE[1]] for e, n in m]


def metres(line):
    return (np.array(line) - (LON, LAT)) * SCALE


def edge(line, heading, tilt, *rings):
    shapes = [Polygon(lonlat(*r)) for r in rings]
    got = low_edge(lonlat(*line), heading, tilt, shapes[0] if len(shapes) == 1 else MultiPolygon(shapes))
    return None if got is None else metres(got)


NORTH = [(0, 0), (0, 100)]
BOX = [(-20, 0), (30, 0), (30, 100), (-20, 100)]


@pytest.mark.parametrize('line, heading, tilt, east', [
    (NORTH, 0, 12, 30), (NORTH, 0, -12, -20), (NORTH[::-1], 180, 12, -20), (NORTH[::-1], 180, -12, 30)])
def test_the_edge_is_on_the_low_side_in_the_direction_of_travel(line, heading, tilt, east):
    got = edge(line, heading, tilt, BOX)
    assert np.abs(got[:, 0] - east).max() < 1.5
    assert np.ptp(got[:, 1]) > 95
    assert (got[-1, 1] > got[0, 1]) == (line[-1][1] > line[0][1])


def test_the_edge_follows_a_bulge():
    got = edge(NORTH, 0, 12, [(-20, 0), (30, 0), (30, 40), (50, 50), (30, 60), (30, 100), (-20, 100)])
    assert abs(got[:, 0].max() - 50) < 2


def test_inside_a_sharp_bend_the_edge_does_not_cross_the_section():
    # north, then east; the low side is the inside of the bend
    got = edge([(0, 0), (0, 100), (100, 100)], 45, 12,
               [(-20, 0), (20, 0), (20, 80), (100, 80), (100, 120), (-20, 120)])
    assert len(got) == 3 and np.abs(got - [(20, 0), (20, 80), (100, 80)]).max() < 2


def test_a_hook_at_an_end_does_not_fold_the_edge_back():
    got = edge([(10, 20), (0, 0), (0, 100)], 0, 12, BOX)
    assert np.abs(got[:, 0] - 30).max() < 1.5 and got[0, 1] < 2


def test_a_section_in_two_pieces_takes_the_one_the_line_runs_in():
    got = edge(NORTH, 0, 12, BOX, [(200, 0), (240, 0), (240, 100), (200, 100)])
    assert np.abs(got[:, 0] - 30).max() < 1.5


def test_a_line_outside_the_outline_has_no_edge():
    assert edge([(300, 0), (300, 100)], 0, 12, BOX) is None


def test_only_tilted_drawn_sections_get_an_edge(tmp_path):
    base = {'tilt': 12.0, 'heading': 0, 'line': lonlat(*NORTH)}
    stats = {'a': base, 'level': {**base, 'tilt': None}, 'link': {**base, 'kind': 'link'}, 'hidden': base,
             'plain': {'tilt': 5.0, 'heading': 0}}
    segstats, drawn = tmp_path / 'segments.json', tmp_path / 'drawn.geojsonl'
    segstats.write_text(json.dumps(stats))
    shape = mapping(Polygon(lonlat(*BOX)))
    drawn.write_text(''.join(json.dumps({'type': 'Feature', 'properties': {'id': i}, 'geometry': shape}) + '\n'
                             for i in ('a', 'level', 'link', 'plain', 'unknown')))
    assert add_low_edges(segstats, drawn) == 1
    got = json.loads(segstats.read_text())
    assert [k for k, v in got.items() if 'low' in v] == ['a']
    assert all(v == round(v, 5) for p in got['a'].pop('low') for v in p)
    assert got == json.loads(json.dumps(stats))


def test_a_change_here_does_not_compute_the_areas_again():
    names = {f.name for f in sources_of('tools.build_surface')}
    assert 'export.py' in names and 'low_edge.py' not in names

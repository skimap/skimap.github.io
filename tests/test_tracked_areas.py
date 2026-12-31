import io
import json

import numpy as np
import pytest

from tools import fetch_lifts, fetch_runs, tracked_areas
from tools.tracked_areas import AreaTracker, descent_points

# Far from the only listed resort (47.0, 10.0). One degree of latitude is 111 km.
LON, LAT = 15.0, 47.8


def gpx(tmp_path, points, name='day'):
    d = tmp_path / 'gpx'
    d.mkdir(exist_ok=True)
    rows = ''.join(f'<trkpt lat="{lat:.6f}" lon="{lon:.6f}">{"" if e is None else f"<ele>{e}</ele>"}</trkpt>'
                   for lon, lat, e in points)
    (d / f'{name}.gpx').write_text('<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">'
                                   f'<trk><trkseg>{rows}</trkseg></trk></gpx>', encoding='utf-8')
    return d


def track(lon, lat, heights, step=0.0002):  # northwards, about 22 m between points
    return [(lon, lat + i * step, h) for i, h in enumerate(heights)]


def down(lon=LON, lat=LAT):
    return track(lon, lat, [1500 - 5 * i for i in range(31)])  # 150 m of drop over 667 m


def run(rid, area_ids, coords, uses=('downhill',), status='operating', sources=()):
    return {'type': 'Feature',
            'properties': {'id': rid, 'name': rid, 'uses': list(uses), 'status': status, 'sources': list(sources),
                           'skiAreas': [{'properties': {'id': a, 'name': a.upper()}} for a in area_ids]},
            'geometry': {'type': 'LineString', 'coordinates': coords}}


def line(lon, lat, length=0.006):
    return [[lon, lat], [lon, lat + length]]


def test_descent_points_are_the_downhill_stretches(tmp_path):
    heights = [1000, 1000, 1000, 980, 950, 958, 940, 930, 960, 990, 1020]  # down 70 with an 8 m counter-climb
    pts = descent_points(gpx(tmp_path, track(LON, LAT, heights)))
    assert pts.shape[1] == 2
    assert np.allclose(pts[:, 1], [LAT + i * 0.0002 for i in range(2, 8)])


@pytest.mark.parametrize('heights', [
    [1000] * 30,                               # flat traverse
    [1000 + 10 * i for i in range(30)],        # lift ride up
    [1000 - i for i in range(30)],             # 29 m of drop only
    [1000, 970, 985, 955, 970, 940],           # climbs of 15 m part it into drops under 50 m
    [None] * 30,                               # no heights
])
def test_no_descent_points(tmp_path, heights):
    assert descent_points(gpx(tmp_path, track(LON, LAT, heights))).shape == (0, 2)


def test_descent_points_reads_every_file_and_skips_a_broken_one(tmp_path, capsys):
    d = gpx(tmp_path, down())
    gpx(tmp_path, down(LON + 1), name='two')
    (d / 'broken.gpx').write_text('<gpx><trk>', encoding='utf-8')
    assert len(descent_points(d)) == 62
    assert 'skipped 1' in capsys.readouterr().err


def tracker(tmp_path, points):
    return AreaTracker(descent_points(gpx(tmp_path, points)))


def test_area_tracked_by_a_descent_along_its_run(tmp_path):
    t = tracker(tmp_path, down())
    assert t.add(run('a', ['x'], line(LON + 0.0002, LAT)))  # 15 m beside the track
    assert t.add(run('b', ['x'], line(LON + 0.01, LAT + 0.01))) is False
    assert t.add(run('c', ['y'], line(LON + 0.001, LAT))) is False  # 75 m beside
    assert t.areas() == {'x': {'name': 'X', 'bbox': [15.0002, 47.8, 15.01, 47.816]}}


def test_two_hundred_metres_summed_over_the_area(tmp_path):
    t = tracker(tmp_path, down())
    t.add(run('a', ['x'], line(LON, LAT, 0.001)))               # 111 m
    assert t.areas() == {}
    t.add(run('b', ['x'], line(LON, LAT + 0.003, 0.001)))       # another 111 m
    assert set(t.areas()) == {'x'}


def test_a_run_counts_for_its_smallest_area_only(tmp_path):
    t = tracker(tmp_path, down())
    t.add(run('a', ['u', 'x'], line(LON, LAT)))
    t.add(run('b', ['u'], line(LON + 0.01, LAT)))               # u has more runs than x
    assert t.run_counts() == {'u': 2, 'x': 1}
    assert t.areas() == {'x': {'name': 'X', 'bbox': [15.0, 47.8, 15.0, 47.806]}}


def test_areas_of_equal_size_go_by_the_lower_id(tmp_path):
    t = tracker(tmp_path, down())
    t.add(run('a', ['z', 'y'], line(LON, LAT)))
    assert set(t.areas()) == {'y'}


def test_an_umbrella_is_tracked_through_its_own_runs(tmp_path):
    t = tracker(tmp_path, down())
    t.add(run('a', ['u'], line(LON, LAT)))
    t.add(run('b', ['u', 'n'], line(LON + 0.01, LAT)))
    assert set(t.areas()) == {'u'}


@pytest.mark.parametrize('points', [
    track(LON, LAT, [1500] * 31),                                # flat traverse along the run
    track(LON, LAT, [1500 + 5 * i for i in range(31)]),          # lift ride up past it
])
def test_area_not_tracked_without_a_descent(tmp_path, points):
    t = tracker(tmp_path, points)
    assert t.add(run('a', ['x'], line(LON, LAT))) is False
    assert t.areas() == {}


def test_only_operating_downhill_lines_count(tmp_path):
    t = tracker(tmp_path, down())
    assert t.add(run('a', ['x'], line(LON, LAT), uses=['nordic'])) is False
    assert t.add(run('b', ['x'], line(LON, LAT), status='abandoned')) is False
    assert t.areas() == {}


@pytest.mark.parametrize('ids, area', [
    (['big', 'small'], 'small'),
    (['none', 'big'], 'big'),      # an area without runs is not the smallest
    (['z-none', 'a-none'], 'a-none'),
])
def test_smallest_is_the_area_with_the_fewest_runs_of_those_with_any(ids, area):
    assert tracked_areas.smallest(ids, {'big': 9, 'small': 2}) == area


@pytest.mark.parametrize('change, wanted', [
    ({}, True),
    ({'status': None}, True),
    ({'status': 'abandoned'}, False),
    ({'uses': ['nordic']}, False),
    ({'uses': None}, False),
])
def test_both_tools_share_what_an_operating_downhill_line_is(change, wanted):
    f = run('a', ['x'], line(LON, LAT))
    f['properties'].update(change)
    assert fetch_runs.operating_downhill is tracked_areas.operating_downhill
    assert tracked_areas.operating_downhill(f) is wanted
    assert tracked_areas.operating_downhill({**f, 'geometry': {'type': 'Polygon', 'coordinates': []}}) is False


# --- the fetchers, end to end

FAR_END = [LON + 0.02, LAT + 0.02]
RUNS = [
    run('far-first', ['x'], line(*FAR_END)),           # of the tracked area, streamed before it is known tracked
    run('loose-far', [], line(LON + 0.01, LAT + 0.01)),  # no area, inside x's box, nowhere near a point
    run('loose-pad', [], line(LON - 0.004, LAT)),        # 300 m outside the box: within the padding
    run('loose-out', [], line(LON - 0.012, LAT)),        # 900 m outside
    run('ridden', ['u', 'x'], line(LON, LAT)),           # u is an umbrella over x and n
    run('neighbour', ['u', 'n'], line(LON + 0.012, LAT)),  # inside x's box but of another area
    run('umbrella-own', ['u'], line(LON + 0.005, LAT)),
    run('home', ['u', 'h'], line(10.0, 47.0)),
    run('nowhere', [], line(20.0, 40.0)),
    # a circuit's ride on x-lift, which OpenSkiMap gives as a run: neither kept nor counted
    run('circuit-lift', ['u', 'x'], line(*FAR_END), sources=[{'type': 'openstreetmap', 'id': 'relation/1'}]),
]


def lift(lid, area_ids, coords, **props):
    f = run(lid, area_ids, coords)
    f['properties'] = {'id': lid, 'name': lid, 'liftType': 'chair_lift', 'status': 'operating',
                       'skiAreas': f['properties']['skiAreas'], **props}
    return f


LIFTS = [
    lift('x-lift', ['x'], line(*FAR_END)),
    lift('x-pass', ['u', 'x'], [[*p, 1500.0] for p in line(*FAR_END)], oneway=False),  # level, runs both ways
    lift('u-lift', ['u'], line(LON, LAT)),
    lift('no-runs', ['x', 'q'], line(LON, LAT)),         # q has no run at all, so it does not count
    lift('only-no-runs', ['q', 'r'], line(*FAR_END)),    # no area of it has a run: none is tracked
    lift('loose', [], line(LON + 0.01, LAT + 0.01)),
    lift('loose-out', [], line(LON - 0.012, LAT)),
    lift('n-lift', ['u', 'n'], line(LON + 0.012, LAT)),
    lift('home', ['h'], line(10.0, 47.0)),
]


@pytest.fixture
def world(tmp_path, monkeypatch):
    root = tmp_path / 'root'
    (root / 'frontend' / 'public').mkdir(parents=True)
    (root / 'frontend' / 'public' / 'map_data.json').write_text(json.dumps({'ski_areas': {'A': [47.0, 10.0]}}))
    for mod, feats in ((fetch_runs, RUNS), (fetch_lifts, LIFTS)):
        monkeypatch.setattr(mod, 'ROOT', str(root))
        (tmp_path / f'{mod.__name__}.src').write_text(json.dumps({'type': 'FeatureCollection', 'features': feats}))

    def call(mod, *args):
        out = tmp_path / f'{mod.__name__}.out'
        url = (tmp_path / f'{mod.__name__}.src').as_uri()
        lifts = ['--lifts-url', (tmp_path / f'{fetch_lifts.__name__}.src').as_uri()] if mod is fetch_runs else []
        monkeypatch.setattr('sys.argv', ['x', '--url', url, '--out', str(out), *lifts, *args])
        mod.main()
        return {f['properties']['id']: f['properties'] for f in json.loads(out.read_text())['features']}, out

    call.root = root
    return call


def test_fetchers_keep_the_tracked_area(world, tmp_path):
    d = gpx(tmp_path, down())
    runs, _ = world(fetch_runs, '--gpx', str(d))
    assert set(runs) == {'far-first', 'loose-far', 'loose-pad', 'ridden', 'home'}
    assert runs['ridden']['area'] == 'x'  # kept for its tracked area: that is its label
    assert runs['home']['area'] == 'u'    # kept near a resort: the first area, as before
    assert runs['far-first']['area'] == 'x' and runs['loose-far']['area'] is None
    listed = json.loads((world.root / 'build' / 'tracked_areas.json').read_text())
    assert list(listed['areas']) == ['x']
    assert listed['runs'] == {'h': 1, 'n': 1, 'u': 4, 'x': 2}
    lifts, _ = world(fetch_lifts)
    assert set(lifts) == {'x-lift', 'x-pass', 'no-runs', 'loose', 'home'}
    assert {i for i, p in lifts.items() if 'back' in p} == {'x-pass'}


@pytest.mark.parametrize('gpx_arg', ['none', 'empty', 'missing'])
def test_without_tracks_the_output_is_todays(world, tmp_path, gpx_arg):
    before_runs = world(fetch_runs)[1].read_bytes()
    before_lifts = world(fetch_lifts)[1].read_bytes()
    world(fetch_runs, '--gpx', str(gpx(tmp_path, down())))  # leaves a tracked list behind
    (tmp_path / 'empty').mkdir()
    args = [] if gpx_arg == 'none' else ['--gpx', str(tmp_path / gpx_arg)]
    runs, out = world(fetch_runs, *args)
    assert set(runs) == {'home'} and out.read_bytes() == before_runs
    lifts, out = world(fetch_lifts)
    assert set(lifts) == {'home'} and out.read_bytes() == before_lifts


def test_the_workflow_fetches_runs_from_the_tracks_before_lifts():
    text = (tracked_areas.REPO / '.github/workflows/tiles.yml').read_text()
    assert 'run: python tools/fetch_runs.py --gpx build/gpx\n' in text
    assert text.index('python tools/fetch_runs.py') < text.index('python tools/fetch_lifts.py')


def test_fetch_runs_lists_the_smallest_area_of_every_kept_run(tmp_path, monkeypatch):
    feed = tmp_path / 'feed.geojson'
    feed.write_text(json.dumps({'type': 'FeatureCollection', 'features': [
        run('a', ['u', 'x'], line(LON, LAT)), run('b', ['u'], line(LON + 0.01, LAT)), run('c', [], line(LON, LAT)),
        run('far', ['y'], line(LON + 9, LAT))]}), encoding='utf-8')
    # map_data.json is written by merge.py and is not in the repository
    (tmp_path / 'frontend' / 'public').mkdir(parents=True)
    (tmp_path / 'frontend' / 'public' / 'map_data.json').write_text(json.dumps({'ski_areas': {'far away': [10.0, 10.0]}}))
    monkeypatch.setattr(fetch_runs, 'ROOT', str(tmp_path))
    out, areas = tmp_path / 'runs.geojson', tmp_path / 'tracked.json'
    monkeypatch.delenv('SKIMAP_OSM_DIR', raising=False)
    monkeypatch.setattr('sys.argv', ['fetch_runs.py', '--gpx', str(gpx(tmp_path, down())), '--out', str(out),
                                     '--url', feed.as_uri(), '--lifts-url', feed.as_uri(), '--areas', str(areas), '--km', '3'])
    fetch_runs.main()
    assert json.loads(areas.read_text(encoding='utf-8'))['own'] == {'a': 'x'}

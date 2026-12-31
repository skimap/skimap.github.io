from tools import fetch_runs


def _run(**p):
    props = {'id': 'r1', 'status': 'operating', 'uses': ['downhill'], **p}
    return {'type': 'Feature', 'properties': props,
            'geometry': {'type': 'LineString', 'coordinates': [[10, 46], [10, 46.001]]}}


def test_keep_feature_area_and_filters():
    near = lambda lon, lat: True
    assert fetch_runs.keep_feature(_run(skiAreas=[{'properties': {'id': 'sa1'}}]), near)['properties']['area'] == 'sa1'
    assert fetch_runs.keep_feature(_run(), near)['properties']['area'] is None
    assert fetch_runs.keep_feature(_run(uses=['nordic']), near) is None
    assert fetch_runs.keep_feature(_run(status='abandoned'), near) is None


def test_an_ungroomed_route_is_marked_and_a_groomed_run_has_no_mark():
    near = lambda lon, lat: True
    for p in ({'grooming': 'backcountry'}, {'difficulty': 'freeride'}, {'difficulty': 'extreme'}):
        f = _run(**p)
        assert fetch_runs.keep_feature(f, near)['properties']['wild'] is True
        assert fetch_runs.keep_feature(fetch_runs.slim(f), near)['properties']['wild'] is True
    for p in ({}, {'grooming': 'classic', 'difficulty': 'expert'}, {'grooming': 'mogul'}):
        assert 'wild' not in fetch_runs.keep_feature(_run(**p), near)['properties']

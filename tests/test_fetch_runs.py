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

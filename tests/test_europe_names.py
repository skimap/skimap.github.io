from tools.europe_names import name_features


def r(id, c, name="Hang", ref=None, diff="easy", area="a1"):
    return {"id": id, "name": name, "ref": ref, "diff": diff, "area": area, "c": c}


def lift(id, c, name="Lift", ref=None, areas=("a1",)):
    return {"id": id, "name": name, "ref": ref, "areas": list(areas), "c": c}


A = [[11.0, 47.0, 2000.0], [11.0, 46.999, 1990.0]]
B = [[11.0, 46.999, 1990.0], [11.0, 46.998, 1980.0]]


def test_touching_pieces_are_one_line():
    (f,) = name_features([r("r1", A), r("r2", B)], [])
    assert f["properties"] == {"kind": "run", "name": "Hang", "diff": "easy", "id": "r1"}
    assert f["geometry"] == {"type": "LineString", "coordinates": [[11.0, 47.0], [11.0, 46.999], [11.0, 46.998]]}
    assert f["tippecanoe"] == {"minzoom": 14}


def test_pieces_that_do_not_touch_or_differ_stay_apart():
    assert len(name_features([r("r1", A), r("r2", B, diff="advanced")], [])) == 2
    assert len(name_features([r("r1", A), r("r2", B, name="Weg")], [])) == 2
    assert len(name_features([r("r1", A), r("r2", B, area="a2")], [])) == 2
    far = [[12.0, 47.0], [12.0, 46.999]]
    got = name_features([r("r1", A), r("r2", far)], [])
    assert sorted(f["properties"]["id"] for f in got) == ["r1", "r2"]


def test_the_number_stands_in_for_a_missing_name():
    got = name_features([r("r1", A, name=None, ref="4"), r("r2", B, name=None, ref=None)], [])
    assert [f["properties"]["name"] for f in got] == ["4"]


def test_lifts_are_named_from_zoom_13():
    (f,) = name_features([], [lift("l1", [p[:2] for p in A], areas=())])
    assert f["properties"] == {"kind": "lift", "name": "Lift", "id": "l1"}
    assert f["tippecanoe"] == {"minzoom": 13}


def test_a_run_and_a_lift_of_one_name_stay_apart():
    got = name_features([r("r1", A)], [lift("l1", [p[:2] for p in B])])
    assert sorted(f["properties"]["kind"] for f in got) == ["lift", "run"]

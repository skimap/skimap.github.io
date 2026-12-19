import json
from pathlib import Path

import pytest

from day.edits import EditError, apply_edits, normalize_edits, pieces_to_gpx
from day.gpx import parse_points

CASES = json.loads((Path(__file__).parent / "fixtures/edits_cases.json").read_text())


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_apply_edits_cases(case):
    assert [[s, p] for s, p in apply_edits(case["pieces"], case["edits"])] == case["out"]


@pytest.mark.parametrize("raw,lengths,code", [
    ({"keep": [3, 1], "cuts": []}, [3, 3], "bad_edits"),
    ({"keep": [0, 9], "cuts": []}, [3, 3], "bad_edits"),
    ({"keep": [-1, 3], "cuts": []}, [3, 3], "bad_edits"),
    ({"keep": None, "cuts": [[1, 2], [2, 3]]}, [3, 3], "bad_edits"),
    ({"keep": None, "cuts": [[3, 4], [0, 1]]}, [3, 3], "bad_edits"),
    ({"keep": None, "cuts": [[4, 9]]}, [3, 3], "bad_edits"),
    ({"keep": [2, 5], "cuts": [[0, 1]]}, [3, 3], "bad_edits"),
    ({"keep": [True, 3], "cuts": []}, [3, 3], "bad_edits"),
    ({"keep": [0.5, 3], "cuts": []}, [3, 3], "bad_edits"),
    ({"keep": [0], "cuts": []}, [3, 3], "bad_edits"),
    ({"keep": None, "cuts": [[i, i] for i in range(0, 102, 2)]}, [120], "bad_edits"),
    ({"keep": [0, 1], "cuts": [[0, 0]]}, [3, 3], "nothing_left"),
    ({"keep": [2, 3], "cuts": []}, [3, 3], "nothing_left"),
    ({"keep": None, "cuts": [[0, 5]]}, [3, 3], "nothing_left"),
    ("x", [3, 3], "bad_edits"),
    (None, [3, 3], "bad_edits")])
def test_normalize_refuses(raw, lengths, code):
    with pytest.raises(EditError) as e:
        normalize_edits(raw, lengths)
    assert e.value.code == code


def test_normalize_drops_no_ops():
    assert normalize_edits({"keep": [0, 5], "cuts": []}, [3, 3]) is None
    assert normalize_edits({}, [3, 3]) is None
    assert normalize_edits({"keep": [0, 5], "cuts": [[3, 3]]}, [3, 3]) == {"keep": None, "cuts": [[3, 3]]}


def test_fifty_cuts_are_allowed():
    cuts = [[i, i] for i in range(0, 100, 2)]
    assert normalize_edits({"cuts": cuts}, [120])["cuts"] == cuts


def test_gpx_round_trip_is_lenient_and_keeps_untimed_points():
    pieces = [[(47.1234567, 12.7654321, 2000.0, 1769940000.0), (47.2, 12.8, None, 1769940010.0)],
              [(47.3, 12.9, 10.0, None), (47.4, 13.0, 11.0, None)]]
    back = parse_points(pieces_to_gpx(pieces))
    assert back[0][0] == (47.1234567, 12.7654321, 2000.0, 1769940000.0)
    assert back[0][1] == (47.2, 12.8, None, 1769940010.0)
    assert back[1] == [(47.3, 12.9, 10.0, None), (47.4, 13.0, 11.0, None)]
    assert b"<time>" not in pieces_to_gpx(pieces[1:])
    assert pieces_to_gpx(pieces).count(b"<trkseg>") == 2

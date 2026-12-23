import pytest

from day.store import DayStore, StoreError
from tests.test_day_store import SECRET, Clock, code

SQ = {"type": "Polygon", "coordinates": [[[12, 47], [12.001, 47], [12.001, 47.001], [12, 47.001], [12, 47]]]}


@pytest.fixture
def store(tmp_path):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, clock=Clock(), editors={"editor1"},
                    resorts=[("Testberg", 47.5, 12.0)])


def test_decide_update_clear_and_export(store):
    d = store.decide("editor1", {"shape": SQ, "resort": "R", "seg": "k-1", "version": "v1", "accept": True})
    assert d["id"].startswith("d-") and d["active"] and store.export_all()["decisions"][0]["accept"] is True
    d2 = store.decide("editor1", {"id": d["id"], "shape": SQ, "hide": True, "accept": False})
    assert d2["hide"] and not d2["accept"]
    store.decide("editor1", {"id": d["id"], "shape": SQ, "hide": False})
    assert store.decisions_list() == [] and store.export_all()["decisions"] == []


def test_update_replaces_the_verdict_and_keeps_the_rest(store):
    d = store.decide("editor1", {"shape": SQ, "resort": "R", "seg": "k-1", "version": "v1",
                                 "run": "Red 4", "signed": 1, "grade": 2})
    d2 = store.decide("editor1", {"id": d["id"], "accept": True})
    assert (d2["accept"], d2["run"], d2["signed"], d2["grade"]) == (True, None, None, None)
    assert (d2["shape"], d2["resort"], d2["seg"], d2["version"]) == (SQ, "R", "k-1", "v1")
    assert store.export_all()["decisions"] == [
        {"id": d["id"], "shape": SQ, "accept": True, "hide": False, "run": None, "signed": None, "grade": None}]


def test_unknown_id_and_missing_shape(store):
    with pytest.raises(StoreError) as e:
        store.decide("editor1", {"id": "d-nope", "shape": SQ, "accept": True})
    assert code(e) == (404, "not_found")
    with pytest.raises(StoreError) as e:
        store.decide("editor1", {"accept": True})
    assert code(e) == (400, "bad_decision")


def test_decide_is_logged_and_undo_restores_the_verdict(store):
    d = store.decide("editor1", {"shape": SQ, "accept": True})
    store.decide("editor1", {"id": d["id"], "hide": True})
    first = store.log_entries()["entries"][0]
    assert (first["action"], first["kind"], first["undoable"]) == ("decide", "decision", True)
    store.undo("owner1", first["id"])
    (row,) = store.decisions_list()
    assert row["accept"] is True and row["hide"] is False


def test_undo_of_a_new_decision_deactivates_it(store):
    store.decide("editor1", {"shape": SQ, "grade": 2})
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    assert store.decisions_list() == []


def test_undo_of_a_creation_keeps_the_row_and_its_shape(store):
    d = store.decide("editor1", {"shape": SQ, "grade": 2})
    store.undo("owner1", store.log_entries()["entries"][0]["id"])
    active, shape = store._db.execute("select active, shape from decisions where id=?", (d["id"],)).fetchone()
    assert active == 0 and shape
    assert store.decisions_list() == []


def test_decisions_list_is_oldest_first_and_active_only(store):
    a = store.decide("editor1", {"shape": SQ, "accept": True})
    b = store.decide("editor1", {"shape": SQ, "hide": True})
    store.decide("editor1", {"shape": SQ})  # no verdict: inactive
    assert [d["id"] for d in store.decisions_list()] == [a["id"], b["id"]]


@pytest.mark.parametrize("body", [
    {"shape": {"type": "Point", "coordinates": [1, 2]}, "accept": True},
    {"shape": {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [0, 0]]]}, "accept": True},
    {"shape": {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1]]]}, "accept": True},  # not closed
    {"shape": {"type": "Polygon", "coordinates": [[[0, 91], [1, 0], [1, 1], [0, 91]]]}, "accept": True},
    {"shape": SQ, "accept": True, "hide": True}, {"shape": SQ, "grade": 3}, {"shape": SQ, "run": "x" * 81},
    {"shape": SQ, "seg": "../x", "accept": True}, {"shape": SQ, "accept": "yes"},
    {"shape": SQ, "signed": 1},  # signed without a run
    {"shape": SQ, "run": "a\nb"}, {"shape": SQ, "version": "v 1", "accept": True},
    {"shape": SQ, "resort": "", "accept": True},
    {"shape": {"type": "Polygon", "coordinates": [[[0, 0], [float("nan"), 0], [1, 1], [0, 0]]]}, "accept": True},
    {"shape": {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]] + [[0, 0]] * 2000]}, "accept": True},
    {"shape": {"type": "Polygon", "coordinates": [[[0, 0], [10 ** 400, 0], [1, 1], [0, 0]]]}, "accept": True},
    {"shape": {"type": "Polygon", "coordinates": [[[0, 0], [float("inf"), 0], [1, 1], [0, 0]]]}, "accept": True},
    {"shape": {"type": "Polygon", "coordinates": [[[0, 0], [0, float("nan")], [1, 1], [0, 0]]]}, "accept": True},
    {"shape": SQ, "grade": True}, {"shape": SQ, "run": "Red", "signed": False},
    {"shape": {"type": "Polygon", "coordinates": SQ["coordinates"][0]}, "accept": True},  # one level too shallow
    {"shape": {"type": "Polygon", "coordinates": [SQ["coordinates"]]}, "accept": True},  # one level too deep
    {"shape": {"type": "MultiPolygon", "coordinates": [[[[0, 0]] * 1001 + [[0, 1], [1, 1], [0, 0]]]] * 2}, "accept": True},
])
def test_bad_decisions_refused(store, body):
    with pytest.raises(StoreError) as e:
        store.decide("editor1", body)
    assert code(e) == (400, "bad_decision") and store.decisions_list() == []


def test_a_multipolygon_is_accepted(store):
    d = store.decide("editor1", {"shape": {"type": "MultiPolygon", "coordinates": [SQ["coordinates"]]}, "accept": True})
    assert d["shape"]["type"] == "MultiPolygon"


def test_hidden_segments_are_the_active_hides_of_the_newest_versions(store):
    def decide(seg, version, **verdict):
        return store.decide("editor1", {"shape": SQ, "seg": seg, "version": version, **(verdict or {"hide": True})})

    assert store.hidden_segments() == {}
    for day in range(1, 22):
        decide("k-1", f"202612{day:02}-0300-abc")
    decide("k-9", "20261221-0300-abc")
    decide("k-2", "20261221-0300-abc")
    decide("k-2", "20261221-0300-abc")  # said twice, listed once
    decide("k-3", "20261221-0300-abc", accept=True)
    withdrawn = decide("k-4", "20261221-0300-abc")
    store.decide("editor1", {"id": withdrawn["id"]})
    store.decide("editor1", {"shape": SQ, "hide": True})  # no section or version to name
    got = store.hidden_segments()
    assert list(got) == [f"202612{day:02}-0300-abc" for day in range(21, 1, -1)]
    assert got["20261221-0300-abc"] == ["k-1", "k-2", "k-9"]

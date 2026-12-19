import json

from tools.europe_rollout import load_priority, prioritised, write_status


def test_load_priority_missing_garbage_and_non_list(tmp_path):
    assert load_priority(tmp_path / "nope.json") == []
    bad = tmp_path / "bad.json"
    bad.write_text("{not json")
    assert load_priority(bad) == []
    obj = tmp_path / "obj.json"
    obj.write_text('{"a": 1}')
    assert load_priority(obj) == []
    empty = tmp_path / "empty.json"
    empty.write_text("")
    assert load_priority(empty) == []


def test_load_priority_keeps_deduplicated_strings(tmp_path):
    p = tmp_path / "p.json"
    p.write_text('["a", 3, "a", "b", null, ["c"]]')
    assert load_priority(p) == ["a", "b"]


def test_load_priority_keeps_only_well_formed_ids(tmp_path):
    p = tmp_path / "p.json"
    p.write_text(json.dumps(["ok_1-X", "a1\n", "../x", "", "x" * 65, "x" * 64]))
    assert load_priority(p) == ["ok_1-X", "x" * 64]


def test_load_priority_is_capped(tmp_path):
    p = tmp_path / "p.json"
    p.write_text(json.dumps([f"a{i}" for i in range(500)]))
    assert len(load_priority(p)) == 100


def test_prioritised_puts_listed_first_in_list_order():
    items = ["a", "b", "c", "d"]
    assert prioritised(items, lambda x: x, ["d", "b"]) == ["d", "b", "a", "c"]


def test_prioritised_ignores_unknown_and_empty_priority():
    items = ["a", "b", "c"]
    assert prioritised(items, lambda x: x, ["zzz", "b", "zzz"]) == ["b", "a", "c"]
    assert prioritised(items, lambda x: x, []) == items
    assert prioritised(items, lambda x: x, ()) == items
    assert prioritised(items, lambda x: x, ["zzz"]) == items


def test_prioritised_duplicate_ids_in_priority_do_not_duplicate_items():
    assert prioritised(["a", "b"], lambda x: x, ["b", "b"]) == ["b", "a"]


def test_write_status_content(tmp_path):
    p = write_status(tmp_path / "s.json", {"sun": {"b": "done", "a": "done", "c": "failed"}, "shade": ["z", "y"]})
    got = json.loads(p.read_text())
    assert got["sun"] == {"done": ["a", "b"], "failed": ["c"]}
    assert got["shade"] == ["y", "z"]
    assert got["built"].endswith("Z") and len(got["built"]) == 20
    assert " " not in p.read_text()


def test_write_status_empty(tmp_path):
    got = json.loads(write_status(tmp_path / "s.json", {}).read_text())
    assert got["sun"] == {"done": [], "failed": []} and got["shade"] == []

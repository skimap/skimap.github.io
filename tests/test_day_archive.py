import base64
import gzip
import json
import re
from pathlib import Path

import pytest

from day.archive import import_archive, main, unique_name, walk_archive
from day.gpx import parse_points
from day.store import TRACK_TARGET, DayStore, StoreError
from tests.test_day_store import SECRET, Clock

ONE_RUN = (Path(__file__).parent / "fixtures" / "day" / "one_run.gpx").read_bytes()
UNTIMED = (b'<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>'
           b'<trkpt lat="47.2" lon="12.7"><ele>2200</ele></trkpt><trkpt lat="47.201" lon="12.701"></trkpt>'
           b'</trkseg></trk></gpx>')


def shifted(data):
    return re.sub(rb'lat="(\d+\.\d+)"', lambda m: b'lat="%.6f"' % (float(m.group(1)) + 0.01), data)


@pytest.fixture
def tree(tmp_path):
    root = tmp_path / "tracks"
    (root / "raw" / "all").mkdir(parents=True)
    (root / "raw" / "x").mkdir()
    (root / "raw" / "all" / "A.gpx").write_bytes(ONE_RUN)
    (root / "raw" / "all" / "B.gpx").write_bytes(UNTIMED)
    (root / "raw" / "all" / "U.gpx").write_bytes(b"<gpx></gpx>")  # no point at all
    (root / "raw" / "x" / "A.gpx").write_bytes(ONE_RUN)
    (root / "raw" / "x" / "C.gpx").write_bytes(shifted(ONE_RUN))
    (root / "raw" / "x" / "notes.html").write_bytes(b"<html></html>")
    return root


@pytest.fixture
def store(tmp_path):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, clock=Clock(), editors={"editor1"},
                    resorts=[("Testberg", 47.2, 12.7)])


def test_import_summary_names_and_states(tree, store):
    s = import_archive(store, tree)
    assert {k: s[k] for k in ("added_map", "added_unsorted", "duplicates", "unreadable")} == \
        {"added_map": 3, "added_unsorted": 1, "duplicates": 1, "unreadable": 1}
    assert s["by_resort"] == {"Testberg": 3, "Unknown": 1}
    assert store.track_row("A")["state"] == "map" and store.track_row("A")["checked"]
    assert store.track_row("U")["points"] is None and store.track_row("C")["state"] == "unsorted"
    assert store.track_row("C")["label"] == "raw/x/C.gpx"
    assert import_archive(store, tree)["duplicates"] == 5
    assert import_archive(store, tree)["added_map"] == 0


def test_untimed_file_imports_with_a_resort_and_points(tree, store):
    import_archive(store, tree)
    b = store.track_row("B")
    assert (b["points"], b["resort"], b["date"]) == (2, "Testberg", None)
    assert b["bbox"] == [12.7, 47.2, 12.701, 47.201]
    a = store.track_row("A")
    assert a["date"] == "2026-02-01" and a["resort"] == "Testberg"


def test_date_comes_from_the_file_name_when_untimed(tree, store):
    (tree / "raw" / "all" / "2020_01_02_10_22_16.gpx").write_bytes(UNTIMED.replace(b"47.2", b"47.3"))
    import_archive(store, tree)
    assert store.track_row("2020_01_02_10_22_16")["date"] == "2020-01-02"


def test_identical_files_in_raw_all_both_import_elsewhere_they_dedupe(tree, store):
    (tree / "raw" / "all" / "A2.gpx").write_bytes(ONE_RUN)
    s = import_archive(store, tree)
    assert store.track_row("A2")["state"] == "map" and s["added_map"] == 4
    assert s["duplicates"] == 1  # only raw/x/A.gpx
    # a second run adds nothing, raw/all included
    s2 = import_archive(store, tree)
    assert s2["added_map"] == s2["added_unsorted"] == 0


def test_export_carries_on_map_archive_byte_for_byte(tree, store):
    import_archive(store, tree)
    ex = store.export_all()
    assert ex["imported"] is True and [a["name"] for a in ex["archive"]] == ["A", "B", "U"]
    gz = base64.b64decode(ex["archive"][0]["gpx_gz"])
    assert gzip.decompress(gz) == (tree / "raw/all/A.gpx").read_bytes()
    assert list(ex) == ["priority", "parts", "archive", "decisions", "imported", "missing", "off_map", "removed", "names"]
    assert ex["missing"] == [] and ex["off_map"] == 1  # C is unsorted


def test_export_before_the_import(store):
    assert store.export_all() == {"priority": [], "parts": [], "archive": [], "decisions": [], "imported": False,
                                  "missing": [], "off_map": 0, "removed": [], "names": []}


def edit(store, tid, edits):
    return store.track_action("editor1", tid, "edits", {"edits": edits})


def test_add_to_map_hide_and_trim_reach_the_export(tree, store):
    import_archive(store, tree)
    assert "C" not in [a["name"] for a in store.export_all()["archive"]]
    store.track_action("owner1", "C", "accept", {})
    names = lambda: [a["name"] for a in store.export_all()["archive"]]
    assert "C" in names()
    store.report(store.create_account("1.1.1.1"), "track", "A", "gps_error")
    store.admin_track("A", "hide", by="owner1")
    assert "A" not in names()
    n = store.track_row("C")["points"]
    assert store.track_points("C")["editable"]
    edit(store, "C", {"keep": [1, n - 2]})
    entry = next(a for a in store.export_all()["archive"] if a["name"] == "C")
    pts = parse_points(gzip.decompress(base64.b64decode(entry["gpx_gz"])))
    assert [len(p) for p in pts] == [n - 2]
    edit(store, "C", None)
    entry = next(a for a in store.export_all()["archive"] if a["name"] == "C")
    assert gzip.decompress(base64.b64decode(entry["gpx_gz"])) == (tree / "raw/x/C.gpx").read_bytes()


def test_an_untimed_archive_file_can_be_trimmed_and_cut(tree, store):
    import_archive(store, tree)
    t = store.track_points("B")
    assert t["editable"] and t["pieces"] == [[[47.2, 12.7, 2200.0, None], [47.201, 12.701, None, None]]]
    with pytest.raises(StoreError) as e:
        edit(store, "B", {"keep": [0, 0]})
    assert e.value.code == "nothing_left"


def test_a_file_without_points_cannot_be_trimmed(tree, store):
    import_archive(store, tree)
    assert store.track_points("U") == {"pieces": [], "editable": False}
    with pytest.raises(StoreError) as e:
        edit(store, "U", {"keep": [0, 1]})
    assert (e.value.status, e.value.code) == (409, "not_editable")


def test_a_cut_makes_trksegs_in_one_archive_file(tree, store):
    (tree / "raw" / "all" / "Long.gpx").write_bytes(ONE_RUN)
    import_archive(store, tree)
    n = store.track_row("Long")["points"]
    edit(store, "Long", {"keep": None, "cuts": [[3, 4]]})
    entry = next(a for a in store.export_all()["archive"] if a["name"] == "Long")
    segs = parse_points(gzip.decompress(base64.b64decode(entry["gpx_gz"])))
    assert [len(s) for s in segs] == [3, n - 5]


def test_a_missing_original_is_not_editable(tree, store):
    import_archive(store, tree)
    orig = store._db.execute("select orig from tracks where id='A'").fetchone()[0]
    (Path(store.path) / "originals" / (orig + ".gpx.gz")).unlink()
    assert store.track_points("A") == {"pieces": [], "editable": False}


def test_an_archive_track_without_a_readable_original_is_named_in_missing(tree, store):
    import_archive(store, tree)
    orig = store._db.execute("select orig from tracks where id='A'").fetchone()[0]
    (Path(store.path) / "originals" / (orig + ".gpx.gz")).unlink()
    store.track_action("owner1", "C", "accept", {})
    edit(store, "C", {"keep": [1, store.track_row("C")["points"] - 2]})
    corrupt = store._db.execute("select orig from tracks where id='C'").fetchone()[0]
    (Path(store.path) / "originals" / (corrupt + ".gpx.gz")).write_bytes(b"not gzip")
    ex = store.export_all()
    assert [a["name"] for a in ex["archive"]] == ["B", "U"]
    assert ex["missing"] == ["A", "C"]
    assert list(ex)[-4:] == ["missing", "off_map", "removed", "names"] and list(ex).index("imported") < list(ex).index("missing")


def test_off_map_counts_archive_tracks_staff_took_off_the_map(tree, store):
    import_archive(store, tree)
    assert store.export_all()["off_map"] == 1  # C, unsorted
    store.track_action("owner1", "A", "bin", {})
    store.report(store.create_account("1.1.1.1"), "track", "B", "gps_error")
    store.admin_track("B", "hide", by="owner1")
    assert store.export_all()["off_map"] == 3
    assert [a["name"] for a in store.export_all()["archive"]] == ["U"]
    assert store.export_all()["removed"] == ["A", "B", "C"]


def test_unique_names():
    assert unique_name("A", {"A", "A (2)"}) == "A (3)"
    assert unique_name("day-x", set()) == "archive day-x"
    assert unique_name("DAY-x", set()) == "archive DAY-x"
    assert len(unique_name("x" * 200, set())) == 100
    assert TRACK_TARGET.fullmatch(unique_name("a/b\x01c\\", set()))
    assert TRACK_TARGET.fullmatch(unique_name("", set()))


def test_names_clash_across_folders(tree, store):
    (tree / "raw" / "x" / "B.gpx").write_bytes(shifted(UNTIMED))
    import_archive(store, tree)
    assert store.track_row("B (2)")["label"] == "raw/x/B.gpx"


def test_walk_archive_order_and_symlinks(tree, tmp_path):
    (tree / "raw" / "all" / "z.GPX").write_bytes(b"x")
    (tree / "raw" / "all" / "link.gpx").symlink_to(tree / "raw" / "all" / "A.gpx")
    got = [(p.relative_to(tree).as_posix(), m) for p, m in walk_archive(tree)]
    assert got == [("raw/all/A.gpx", True), ("raw/all/B.gpx", True), ("raw/all/U.gpx", True),
                   ("raw/all/z.GPX", True), ("raw/x/A.gpx", False), ("raw/x/C.gpx", False)]


def test_import_logs_one_row_and_sets_the_flag(tree, store):
    import_archive(store, tree)
    (e,) = [x for x in store.log_entries()["entries"] if x["action"] == "import"]
    assert (e["role"], e["kind"], e["target"], e["undoable"]) == ("owner", "archive", "", False)
    assert store._db.execute("select value from meta where key='archive_imported'").fetchone()[0] == "1"


def test_cli_refuses_a_folder_without_raw_all(tmp_path, capsys):
    with pytest.raises(SystemExit) as e:
        main([str(tmp_path), "--data", str(tmp_path / "data")])
    assert e.value.code == 2


def test_cli_imports_and_prints(tree, tmp_path, capsys):
    main([str(tree), "--data", str(tmp_path / "d2")])
    out = capsys.readouterr().out
    assert "3 on the map" in out and "Unknown: 1" in out


def test_import_keeps_owner_push_subscriptions(tree, tmp_path):
    data = str(tmp_path / "pushdata")
    s = DayStore(data, SECRET, {"o"})
    s.add_push("o", "https://push.example/1")
    before = s.push_endpoints()
    s._db.close()
    imp = DayStore(data, b"", (), prune_push=False)
    import_archive(imp, tree)
    imp._db.close()
    again = DayStore(data, SECRET, {"o"})
    assert again.push_endpoints() == before and before


def test_export_pagination_with_two_edited_tracks(tree, store):
    import_archive(store, tree)
    store.track_action("owner1", "C", "accept", {})
    store.EXPORT_BATCH = 1
    n = store.track_row("A")["points"]
    edit(store, "A", {"keep": [1, n - 2]})
    edit(store, "C", {"keep": [1, n - 2]})
    names = [a["name"] for a in store.export_all()["archive"]]
    assert names == ["A", "B", "C", "U"]

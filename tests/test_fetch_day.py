import io
import json
import urllib.error
from pathlib import Path

import pytest

from tools import fetch_day
from tools.build_vectors import mark_uploaded


class Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def opener_for(body, seen=None):
    def op(req, timeout=None):
        if seen is not None:
            seen.append(req)
        return Resp(json.dumps(body).encode() if not isinstance(body, bytes) else body)
    return op


def part(pid="day-abc_1-0", season="2025-26", points=None):
    return {"id": pid, "season": season, "official": False,
            "points": points or [[46.5, 12.1, 2000.0, 0], [46.49, 12.1, 1990.5, 61]]}


def test_writes_gpx_with_anchor_times(tmp_path):
    seen = []
    n = fetch_day.fetch("https://x.test/day/", "tok", tmp_path, opener_for({"parts": [part()]}, seen))
    assert n == 1
    assert seen[0].full_url == "https://x.test/day/export"
    assert seen[0].get_header("Authorization") == "Bearer tok"
    text = (tmp_path / "day-abc_1-0.gpx").read_text()
    assert text.count("<trkseg>") == 1 and text.count("<trkpt") == 2
    assert "<time>2026-02-01T10:00:00Z</time>" in text
    assert "<time>2026-02-01T10:01:01Z</time>" in text
    assert "<ele>2000.0</ele>" in text
    assert "2025" not in text and "name" not in text


@pytest.mark.parametrize("bad", ["../x", "day-a/b", "x-1", "day-", "day-" + "a" * 65])
def test_unsafe_id_skipped(tmp_path, bad):
    assert fetch_day.fetch("https://x.test", "t", tmp_path, opener_for({"parts": [part(bad)]})) == 0
    assert list(tmp_path.iterdir()) == []


def test_bad_values_skipped(tmp_path):
    parts = [part("day-a", season="2025/26"), part("day-b", season="2025-27"),
             part("day-c", points=[[91, 0, 1, 0], [0, 0, 1, 1]]),
             part("day-d", points=[[0, 181, 1, 0], [0, 0, 1, 1]]),
             part("day-e", points=[[0, 0, float("nan"), 0], [0, 0, 1, 1]]),
             part("day-f", points=[[0, 0, 1, 0]]),
             part("day-g", points=[[0, 0, 1, -5], [0, 0, 1, 1]]),
             part("day-ok")]
    body = json.dumps({"parts": parts}).encode()
    assert fetch_day.fetch("https://x.test", "t", tmp_path, opener_for(body)) == 1
    assert [p.name for p in tmp_path.iterdir()] == ["day-ok.gpx"]


def test_oversize_response_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(fetch_day, "MAX_BYTES", 100)
    with pytest.raises(ValueError):
        fetch_day.fetch("https://x.test", "t", tmp_path, opener_for(b"x" * 500))


def test_main_skips_when_unconfigured(monkeypatch, capsys):
    monkeypatch.delenv("DAY_URL", raising=False)
    monkeypatch.delenv("DAY_EXPORT_TOKEN", raising=False)
    fetch_day.main()
    assert "day export: skipped (not configured)" in capsys.readouterr().out


@pytest.mark.parametrize("exc", [
    urllib.error.HTTPError("u", 401, "Unauthorized", {}, None),
    urllib.error.URLError("down"),
    TimeoutError("slow"),
])
def test_main_survives_errors(monkeypatch, capsys, tmp_path, exc):
    monkeypatch.setenv("DAY_URL", "https://x.test/day")
    monkeypatch.setenv("DAY_EXPORT_TOKEN", "t")
    monkeypatch.setattr(fetch_day, "OUT_DIR", tmp_path)

    def boom(req, timeout=None):
        raise exc
    monkeypatch.setattr(fetch_day, "no_redirect_open", boom)
    fetch_day.main()
    assert "day export: skipped (" in capsys.readouterr().out
    assert list(tmp_path.iterdir()) == []


def test_main_bad_json_skips(monkeypatch, capsys, tmp_path):
    monkeypatch.setenv("DAY_URL", "https://x.test/day")
    monkeypatch.setenv("DAY_EXPORT_TOKEN", "t")
    monkeypatch.setattr(fetch_day, "OUT_DIR", tmp_path)
    monkeypatch.setattr(fetch_day, "no_redirect_open", opener_for(b"<html>"))
    fetch_day.main()
    assert "day export: skipped (" in capsys.readouterr().out


def test_mark_uploaded():
    recs = [{"file": "day-abc-0.gpx", "date": "2026-02-01"}, {"file": "2019_02_25_09_15_38.gpx", "date": "2019-02-25"},
            {"file": "day-x", "date": ""}, {"file": "myday-1.gpx", "date": "2020-01-01"}]
    out = mark_uploaded(recs)
    assert [r["date"] for r in out] == [None, "2019-02-25", None, "2020-01-01"]
    assert out[1] is recs[1]


def test_huge_integer_skips_only_that_part(tmp_path):
    big = "[46.5, 12.1, " + "9" * 400 + ", 0]"
    body = ('{"parts": [{"id": "day-big", "season": "2025-26", "official": false, "points": [' + big +
            ', [46.4, 12.1, 1, 5]]}, ' + json.dumps(part("day-ok1")) + ', ' + json.dumps(part("day-ok2")) + ']}').encode()
    assert fetch_day.fetch("https://x.test", "t", tmp_path, opener_for(body)) == 2
    assert sorted(p.name for p in tmp_path.iterdir()) == ["day-ok1.gpx", "day-ok2.gpx"]


def test_stale_files_removed_new_kept(tmp_path):
    (tmp_path / "day-stale.gpx").write_text("old")
    (tmp_path / "2019_02_25.gpx").write_text("mine")
    (tmp_path / "day-keep.gpx").write_text("old")
    fetch_day.fetch("https://x.test", "t", tmp_path, opener_for({"parts": [part("day-keep"), part("day-new")]}))
    assert sorted(p.name for p in tmp_path.iterdir()) == ["2019_02_25.gpx", "day-keep.gpx", "day-new.gpx"]
    assert "<trkseg>" in (tmp_path / "day-keep.gpx").read_text()


def test_failed_fetch_deletes_nothing(tmp_path):
    (tmp_path / "day-stale.gpx").write_text("old")
    with pytest.raises(urllib.error.URLError):
        def boom(req, timeout=None):
            raise urllib.error.URLError("down")
        fetch_day.fetch("https://x.test", "t", tmp_path, boom)
    assert (tmp_path / "day-stale.gpx").read_text() == "old"


def test_write_error_keeps_stale_files(tmp_path, monkeypatch):
    (tmp_path / "day-stale.gpx").write_text("old")
    real = Path.write_text

    def flaky(self, *a, **k):
        if self.name.startswith("day-new"):
            raise OSError("disk full")
        return real(self, *a, **k)
    monkeypatch.setattr(Path, "write_text", flaky)
    with pytest.raises(OSError):
        fetch_day.fetch("https://x.test", "t", tmp_path, opener_for({"parts": [part("day-new")]}))
    assert (tmp_path / "day-stale.gpx").read_text() == "old"


@pytest.mark.parametrize("url", ["http://x.test/day", "ftp://x.test/day", "x.test/day", "file:///etc/passwd"])
def test_main_refuses_a_non_https_url(monkeypatch, capsys, tmp_path, url):
    monkeypatch.setenv("DAY_URL", url)
    monkeypatch.setenv("DAY_EXPORT_TOKEN", "t")
    monkeypatch.setattr(fetch_day, "OUT_DIR", tmp_path)
    seen = []
    monkeypatch.setattr(fetch_day, "no_redirect_open", opener_for({"parts": []}, seen))
    fetch_day.main()
    assert capsys.readouterr().out.strip() == "day export: skipped (DAY_URL must be https)"
    assert seen == []


def test_redirects_are_not_followed():
    import http.server
    import threading
    hits = []

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append((self.path, self.headers.get("Authorization")))
            if self.path.endswith("/export"):
                self.send_response(302)
                self.send_header("Location", "/elsewhere")
                self.end_headers()
            else:
                self.send_response(200)
                self.end_headers()

        def log_message(self, *a):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with pytest.raises(urllib.error.HTTPError) as e:
            fetch_day.fetch(f"http://127.0.0.1:{srv.server_address[1]}/day", "tok", "/nonexistent-never-made",
                            fetch_day.no_redirect_open)
        assert e.value.code == 302
    finally:
        srv.shutdown()
        srv.server_close()
    assert [h[0] for h in hits] == ["/day/export"]


def test_drop_hidden_archive_removes_only_named_archive_files(tmp_path):
    from tools.fetch_day import drop_hidden_archive
    for n in ["Mátra 5.gpx", "keep.gpx", "day-a-0.gpx"]:
        (tmp_path / n).write_text("x")
    (tmp_path.parent / "outside.gpx").write_text("x")
    gone = drop_hidden_archive(["Mátra 5", "day-a-0", "../outside", "a/b", "", 5, "missing"], tmp_path)
    assert gone == ["Mátra 5"]
    assert sorted(p.name for p in tmp_path.iterdir()) == ["day-a-0.gpx", "keep.gpx"]
    assert (tmp_path.parent / "outside.gpx").exists()


def test_priority_written_from_the_export(tmp_path):
    p = tmp_path / "priority.json"
    fetch_day.fetch("https://x.test/day", "t", tmp_path / "o", opener_for({"priority": ["a1", "b_2"], "parts": []}), priority_path=p)
    assert json.loads(p.read_text()) == ["a1", "b_2"]


def test_hostile_priority_values_are_dropped(tmp_path):
    p = tmp_path / "priority.json"
    body = {"priority": ["../x", 3, "a1", "a1", None, "x" * 65], "parts": []}
    fetch_day.fetch("https://x.test/day", "t", tmp_path / "o", opener_for(body), priority_path=p)
    assert json.loads(p.read_text()) == ["a1"]


def test_trailing_newline_id_is_dropped(tmp_path):
    p = tmp_path / "priority.json"
    fetch_day.fetch("https://x.test/day", "t", tmp_path / "o", opener_for({"priority": ["a1\n", "b2"], "parts": []}), priority_path=p)
    assert json.loads(p.read_text()) == ["b2"]


@pytest.mark.parametrize("pri", [None, "abc", {"a": 1}, 5])
def test_missing_or_malformed_priority_writes_an_empty_list(tmp_path, pri):
    p = tmp_path / "priority.json"
    body = {"parts": []} if pri is None else {"priority": pri, "parts": []}
    fetch_day.fetch("https://x.test/day", "t", tmp_path / "o", opener_for(body), priority_path=p)
    assert json.loads(p.read_text()) == []


def test_priority_capped_at_100(tmp_path):
    p = tmp_path / "priority.json"
    body = {"priority": ["a%d" % i for i in range(150)], "parts": []}
    fetch_day.fetch("https://x.test/day", "t", tmp_path / "o", opener_for(body), priority_path=p)
    assert json.loads(p.read_text()) == ["a%d" % i for i in range(100)]


def test_no_priority_path_writes_no_file(tmp_path):
    fetch_day.fetch("https://x.test/day", "t", tmp_path / "o", opener_for({"priority": ["a"], "parts": []}))
    assert not list(tmp_path.glob("*.json"))


def test_a_cut_part_becomes_one_file_with_a_trkseg_per_piece(tmp_path):
    a = [[46.5, 12.1, 2000.0, 0], [46.49, 12.1, 1990.5, 61]]
    b = [[46.4, 12.1, None, 120], [46.39, 12.1, 1900.0, 180]]
    p = part(points=a)
    p["pieces"] = [a, b]
    assert fetch_day.fetch("https://x.test", "t", tmp_path, opener_for({"parts": [p]})) == 1
    text = (tmp_path / "day-abc_1-0.gpx").read_text()
    assert text.count("<trkseg>") == 2 and text.count("<trkpt") == 4
    bad = dict(p, pieces=[a, b[:1]])
    assert fetch_day.fetch("https://x.test", "t", tmp_path, opener_for({"parts": [bad]})) == 0

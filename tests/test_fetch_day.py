import base64
import gzip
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



def gz64(data=b"<gpx>M</gpx>"):
    return base64.b64encode(gzip.compress(data)).decode()


def export(imported=True, **kw):
    return {"priority": [], "parts": [part()], "archive": [{"name": "Mátra 5", "gpx_gz": gz64()}],
            "decisions": [{"id": "d-1"}], "imported": imported, **kw}


class Rig:
    """Every path run() touches, inside tmp_path."""

    def __init__(self, tmp):
        self.out, self.legacy = tmp / "build/gpx", tmp / "legacy"
        self.cache, self.dec = tmp / "build/cache.json.gz", tmp / "build/day/decisions.json"
        self.pri, self.exp = tmp / "build/priority.json", tmp / "build/day-exported.json"

    def run(self, body, url="https://x.test/day", seen=None):
        op = body if callable(body) else opener_for(body, seen)
        return fetch_day.run(url, "tok", self.cache, op, self.out, self.legacy, self.dec, self.pri, self.exp)

    def names(self):
        return sorted(p.name for p in self.out.iterdir())


@pytest.fixture
def rig(tmp_path):
    r = Rig(tmp_path)
    r.legacy.mkdir()
    return r


def down(req, timeout=None):
    raise urllib.error.URLError("down")


def test_writes_gpx_with_anchor_times(rig):
    seen = []
    assert rig.run({"parts": [part()]}, "https://x.test/day/", seen) == "live"
    assert seen[0].full_url == "https://x.test/day/export"
    assert seen[0].get_header("Authorization") == "Bearer tok"
    text = (rig.out / "day-abc_1-0.gpx").read_text()
    assert text.count("<trkseg>") == 1 and text.count("<trkpt") == 2
    assert "<time>2026-02-01T10:00:00Z</time>" in text
    assert "<time>2026-02-01T10:01:01Z</time>" in text
    assert "<ele>2000.0</ele>" in text
    assert "2025" not in text and "name" not in text


@pytest.mark.parametrize("bad", ["../x", "day-a/b", "x-1", "day-", "day-" + "a" * 65])
def test_unsafe_id_skipped(rig, bad):
    rig.run({"parts": [part(bad), part("day-ok")]})
    assert rig.names() == ["day-ok.gpx"]


def test_bad_values_skipped(rig):
    parts = [part("day-a", season="2025/26"), part("day-b", season="2025-27"),
             part("day-c", points=[[91, 0, 1, 0], [0, 0, 1, 1]]),
             part("day-d", points=[[0, 181, 1, 0], [0, 0, 1, 1]]),
             part("day-e", points=[[0, 0, float("nan"), 0], [0, 0, 1, 1]]),
             part("day-f", points=[[0, 0, 1, 0]]),
             part("day-g", points=[[0, 0, 1, -5], [0, 0, 1, 1]]),
             part("day-ok")]
    rig.run(json.dumps({"parts": parts}).encode())
    assert rig.names() == ["day-ok.gpx"]


def test_oversize_response_refused(monkeypatch):
    monkeypatch.setattr(fetch_day, "MAX_BYTES", 100)
    with pytest.raises(ValueError):
        fetch_day.fetch_raw("https://x.test", "t", opener_for(b"x" * 500))


def test_main_skips_when_unconfigured(monkeypatch, capsys, tmp_path):
    r = Rig(tmp_path)
    r.legacy.mkdir()
    (r.legacy / "a.gpx").write_text("x")
    for name, v in [("OUT_DIR", r.out), ("LEGACY_DIR", r.legacy), ("CACHE_PATH", r.cache), ("DECISIONS", r.dec),
                    ("PRIORITY_FILE", r.pri), ("EXPORTED_FILE", r.exp)]:
        monkeypatch.setattr(fetch_day, name, v)
    monkeypatch.delenv("DAY_URL", raising=False)
    monkeypatch.delenv("DAY_EXPORT_TOKEN", raising=False)
    fetch_day.main()
    out = capsys.readouterr().out
    assert "day export: skipped (not configured)" in out and "(repository)" in out
    assert r.names() == ["a.gpx"]


@pytest.fixture
def main_rig(monkeypatch, tmp_path):
    r = Rig(tmp_path)
    for name, v in [("OUT_DIR", r.out), ("LEGACY_DIR", r.legacy), ("CACHE_PATH", r.cache), ("DECISIONS", r.dec),
                    ("PRIORITY_FILE", r.pri), ("EXPORTED_FILE", r.exp)]:
        monkeypatch.setattr(fetch_day, name, v)
    monkeypatch.setenv("DAY_URL", "https://x.test/day")
    monkeypatch.setenv("DAY_EXPORT_TOKEN", "t")
    return r


@pytest.mark.parametrize("exc", [
    urllib.error.HTTPError("u", 401, "Unauthorized", {}, None),
    urllib.error.URLError("down"),
    TimeoutError("slow"),
])
def test_main_survives_errors_with_the_repository_archive(monkeypatch, capsys, main_rig, exc):
    main_rig.legacy.mkdir()
    (main_rig.legacy / "a.gpx").write_text("x")

    def boom(req, timeout=None):
        raise exc
    monkeypatch.setattr(fetch_day, "no_redirect_open", boom)
    fetch_day.main()
    out = capsys.readouterr().out
    assert "live fetch failed" in out and "(repository)" in out
    assert main_rig.names() == ["a.gpx"]


def test_main_bad_json_uses_the_repository_archive(monkeypatch, capsys, main_rig):
    main_rig.legacy.mkdir()
    (main_rig.legacy / "a.gpx").write_text("x")
    monkeypatch.setattr(fetch_day, "no_redirect_open", opener_for(b"<html>"))
    fetch_day.main()
    assert "live fetch failed" in capsys.readouterr().out
    assert main_rig.names() == ["a.gpx"]


def test_main_exits_when_there_is_no_archive_at_all(monkeypatch, capsys, main_rig):
    monkeypatch.setattr(fetch_day, "no_redirect_open", down)  # LEGACY_DIR is missing, nothing cached
    with pytest.raises(SystemExit) as e:
        fetch_day.main()
    assert e.value.code == 1
    assert "no archive" in capsys.readouterr().out
    assert not main_rig.out.exists()


def test_main_exits_when_writing_fails_after_data_was_obtained(monkeypatch, capsys, main_rig):
    monkeypatch.setattr(fetch_day, "no_redirect_open", opener_for(export()))
    monkeypatch.setattr(fetch_day, "write_tracks", lambda *a: (_ for _ in ()).throw(OSError("disk full")))
    with pytest.raises(SystemExit) as e:
        fetch_day.main()
    assert e.value.code == 1
    assert "OSError" in capsys.readouterr().out


def test_main_reports_the_source_for_the_workflow(monkeypatch, main_rig, tmp_path):
    gh = tmp_path / "gh_output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(gh))
    monkeypatch.setattr(fetch_day, "no_redirect_open", opener_for(export()))
    fetch_day.main()
    assert gh.read_text() == "source=live\n"
    monkeypatch.setattr(fetch_day, "no_redirect_open", down)
    fetch_day.main()
    assert gh.read_text() == "source=live\nsource=cached\n"


def test_mark_uploaded():
    recs = [{"file": "day-abc-0.gpx", "date": "2026-02-01"}, {"file": "2019_02_25_09_15_38.gpx", "date": "2019-02-25"},
            {"file": "day-x", "date": ""}, {"file": "myday-1.gpx", "date": "2020-01-01"}]
    out = mark_uploaded(recs)
    assert [r["date"] for r in out] == [None, "2019-02-25", None, "2020-01-01"]
    assert out[1] is recs[1]


def test_huge_integer_skips_only_that_part(rig):
    big = "[46.5, 12.1, " + "9" * 400 + ", 0]"
    body = ('{"parts": [{"id": "day-big", "season": "2025-26", "official": false, "points": [' + big +
            ', [46.4, 12.1, 1, 5]]}, ' + json.dumps(part("day-ok1")) + ', ' + json.dumps(part("day-ok2")) + ']}').encode()
    rig.run(body)
    assert rig.names() == ["day-ok1.gpx", "day-ok2.gpx"]


def test_stale_files_removed_new_kept(rig):
    rig.out.mkdir(parents=True)
    (rig.out / "day-stale.gpx").write_text("old")
    (rig.out / "day-keep.gpx").write_text("old")
    rig.run({"parts": [part("day-keep"), part("day-new")], "imported": True,
             "archive": [{"name": "2019_02_25", "gpx_gz": gz64()}]})
    assert rig.names() == ["2019_02_25.gpx", "day-keep.gpx", "day-new.gpx"]
    assert "<trkseg>" in (rig.out / "day-keep.gpx").read_text()


def test_failed_fetch_deletes_nothing(rig):
    rig.out.mkdir(parents=True)
    (rig.out / "day-stale.gpx").write_text("old")
    (rig.legacy / "a.gpx").write_text("x")
    assert rig.run(down) == "none"  # the swap replaces it with the repository archive, never an empty folder
    assert rig.names() == ["a.gpx"]


def test_write_error_keeps_the_previous_folder_whole(rig, monkeypatch):
    rig.out.mkdir(parents=True)
    (rig.out / "day-stale.gpx").write_text("old")
    real = Path.write_text

    def flaky(self, *a, **k):
        if self.name.startswith("day-new"):
            raise OSError("disk full")
        return real(self, *a, **k)
    monkeypatch.setattr(Path, "write_text", flaky)
    with pytest.raises(OSError):
        rig.run({"parts": [part("day-ok"), part("day-new")], "imported": True,
                 "archive": [{"name": "a", "gpx_gz": gz64()}]})
    assert rig.names() == ["day-stale.gpx"] and (rig.out / "day-stale.gpx").read_text() == "old"
    assert [p.name for p in rig.out.parent.iterdir() if p.name.startswith("gpx.")] == []  # temp dir cleaned


def test_an_empty_result_is_never_swapped_in(rig):
    rig.out.mkdir(parents=True)
    (rig.out / "day-stale.gpx").write_text("old")
    with pytest.raises(ValueError):
        rig.run({"parts": [], "archive": [], "imported": False})
    assert rig.names() == ["day-stale.gpx"]


@pytest.mark.parametrize("url", ["http://x.test/day", "ftp://x.test/day", "x.test/day", "file:///etc/passwd"])
def test_main_refuses_a_non_https_url(monkeypatch, capsys, main_rig, url):
    main_rig.legacy.mkdir()
    (main_rig.legacy / "a.gpx").write_text("x")
    monkeypatch.setenv("DAY_URL", url)
    seen = []
    monkeypatch.setattr(fetch_day, "no_redirect_open", opener_for({"parts": []}, seen))
    fetch_day.main()
    assert "day export: skipped (DAY_URL must be https)" in capsys.readouterr().out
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
            fetch_day.fetch_raw(f"http://127.0.0.1:{srv.server_address[1]}/day", "tok", fetch_day.no_redirect_open)
        assert e.value.code == 302
    finally:
        srv.shutdown()
        srv.server_close()
    assert [h[0] for h in hits] == ["/day/export"]




def test_priority_written_from_the_export(rig):
    rig.run({"priority": ["a1", "b_2"], "parts": [part()]})
    assert json.loads(rig.pri.read_text()) == ["a1", "b_2"]


def test_hostile_priority_values_are_dropped(rig):
    rig.run({"priority": ["../x", 3, "a1", "a1", None, "x" * 65], "parts": [part()]})
    assert json.loads(rig.pri.read_text()) == ["a1"]


def test_trailing_newline_id_is_dropped(rig):
    rig.run({"priority": ["a1\n", "b2"], "parts": [part()]})
    assert json.loads(rig.pri.read_text()) == ["b2"]


@pytest.mark.parametrize("pri", [None, "abc", {"a": 1}, 5])
def test_missing_or_malformed_priority_writes_an_empty_list(rig, pri):
    rig.run({"parts": [part()]} if pri is None else {"priority": pri, "parts": [part()]})
    assert json.loads(rig.pri.read_text()) == []


def test_priority_capped_at_100(rig):
    rig.run({"priority": ["a%d" % i for i in range(150)], "parts": [part()]})
    assert json.loads(rig.pri.read_text()) == ["a%d" % i for i in range(100)]


def test_priority_survives_in_the_cached_export(rig):
    rig.run({"priority": ["a1"], "parts": [part()]})
    rig.pri.unlink()
    assert rig.run(down) == "cached"
    assert json.loads(rig.pri.read_text()) == ["a1"]


def test_priority_is_an_empty_list_when_nothing_was_obtained(rig):
    (rig.legacy / "a.gpx").write_text("x")
    rig.run(down)
    assert json.loads(rig.pri.read_text()) == []


def test_a_cut_part_becomes_one_file_with_a_trkseg_per_piece(rig):
    a = [[46.5, 12.1, 2000.0, 0], [46.49, 12.1, 1990.5, 61]]
    b = [[46.4, 12.1, None, 120], [46.39, 12.1, 1900.0, 180]]
    p = part(points=a)
    p["pieces"] = [a, b]
    rig.run({"parts": [p]})
    text = (rig.out / "day-abc_1-0.gpx").read_text()
    assert text.count("<trkseg>") == 2 and text.count("<trkpt") == 4
    bad = dict(p, pieces=[a, b[:1]])
    rig.run({"parts": [bad, part("day-ok")]})
    assert rig.names() == ["day-ok.gpx"]


def test_live_export_writes_archive_parts_decisions_and_caches(rig):
    (rig.legacy / "old.gpx").write_text("x")
    assert rig.run(export()) == "live"
    assert rig.names() == ["Mátra 5.gpx", "day-abc_1-0.gpx"]
    assert (rig.out / "Mátra 5.gpx").read_bytes() == b"<gpx>M</gpx>"
    assert json.loads(rig.dec.read_text()) == [{"id": "d-1"}]
    cached = json.loads(gzip.decompress(rig.cache.read_bytes()))
    assert cached["export"]["imported"] is True and cached["exported"] > 1e9


def test_exported_time_file_and_the_summary_line(rig, capsys):
    rig.run(export())
    rec = json.loads(rig.exp.read_text())
    assert rec["source"] == "live" and abs(rec["exported"] - __import__("time").time()) < 60
    assert "day export: 1 parts, 1 archive files (live)" in capsys.readouterr().out


def test_unreachable_server_uses_the_cache_with_its_own_time(rig, monkeypatch, capsys):
    monkeypatch.setattr(fetch_day.time, "time", lambda: 1_700_000_000.7)
    rig.run(export())
    first = rig.names()
    for p in rig.out.iterdir():
        p.unlink()
    rig.dec.unlink()
    monkeypatch.setattr(fetch_day.time, "time", lambda: 1_700_000_000 + 86400)
    capsys.readouterr()
    assert rig.run(down) == "cached"
    assert rig.names() == first
    assert json.loads(rig.dec.read_text()) == [{"id": "d-1"}]
    assert json.loads(rig.exp.read_text()) == {"exported": 1_700_000_000, "source": "cached"}
    said = capsys.readouterr().out
    assert "day export: 1 parts, 1 archive files (cached)" in said and "::warning::day export: drawing a copy that is 1.0 days old" in said
    monkeypatch.setattr(fetch_day.time, "time", lambda: 1_700_000_000 + 8 * 86400)
    with pytest.raises(fetch_day.NoArchive, match="8 days old"):  # a week without the server: the build says so
        rig.run(down)


def test_a_fetch_is_tried_again_but_not_with_a_refused_token(rig):
    asked, server = [], opener_for(export())

    def flaky(req, timeout=None):
        asked.append(1)
        if len(asked) < 3:
            raise OSError("reset")
        return server(req, timeout)

    assert rig.run(flaky) == "live" and len(asked) == 3
    asked.clear()

    def refused(req, timeout=None):
        asked.append(1)
        raise fetch_day.urllib.request.HTTPError(req.full_url, 403, "no", {}, None)

    assert rig.run(refused) == "cached" and len(asked) == 1


def test_truncated_export_uses_the_cache(rig):
    rig.run(export())
    cut = json.dumps(export(parts=[part("day-other")])).encode()[:-10]
    assert rig.run(cut) == "cached"
    assert rig.names() == ["Mátra 5.gpx", "day-abc_1-0.gpx"]


def test_a_failed_live_fetch_does_not_overwrite_the_cache(rig):
    rig.run(export())
    before = rig.cache.read_bytes()
    rig.run(down)
    rig.run(b"{not json")
    assert rig.cache.read_bytes() == before


# mtime=0: the bytes are in the test's name, and every process of pytest -n must find the same names.
@pytest.mark.parametrize("junk", [b"", b"not gzip", gzip.compress(b"[1,2]", mtime=0), gzip.compress(b'{"exported":1}', mtime=0)])
def test_an_unreadable_cache_counts_as_no_cache(rig, junk):
    (rig.legacy / "a.gpx").write_text("x")
    rig.cache.parent.mkdir(parents=True, exist_ok=True)
    rig.cache.write_bytes(junk)
    assert rig.run(down) == "none"
    assert rig.names() == ["a.gpx"]


def test_before_the_import_the_repository_archive_is_read(rig):
    for n in ("a", "x"):
        (rig.legacy / f"{n}.gpx").write_text(n)

    def op(req, timeout=None):
        body = {"files": ["x"]} if req.full_url.endswith("/hidden") else export(imported=False)
        return Resp(json.dumps(body).encode())
    assert rig.run(op) == "live"
    assert rig.names() == ["a.gpx", "day-abc_1-0.gpx"]


def test_the_cached_export_before_the_import_also_reads_the_repository(rig, capsys):
    (rig.legacy / "a.gpx").write_text("a")
    rig.run(lambda req, timeout=None: Resp(json.dumps(export(imported=False)).encode()) if req.full_url.endswith("/export")
            else Resp(b'{"files": []}'))
    capsys.readouterr()
    assert rig.run(down) == "cached"
    assert rig.names() == ["a.gpx", "day-abc_1-0.gpx"]
    assert "(repository)" in capsys.readouterr().out


def test_no_server_no_cache(rig):
    (rig.legacy / "a.gpx").write_text("a")
    assert rig.run(down) == "none"
    assert rig.names() == ["a.gpx"]
    assert json.loads(rig.dec.read_text()) == []
    assert not rig.exp.exists()


def test_no_server_no_cache_no_repository_archive(rig):
    rig.legacy.rmdir()
    with pytest.raises(fetch_day.NoArchive):
        rig.run(down)
    assert not rig.out.exists()


def test_a_missing_repository_archive_does_not_touch_the_old_folder(rig):
    rig.legacy.rmdir()
    rig.out.mkdir(parents=True)
    (rig.out / "day-old.gpx").write_text("old")
    with pytest.raises(fetch_day.NoArchive):
        rig.run(down)
    assert rig.names() == ["day-old.gpx"]


@pytest.mark.parametrize("name", ["../x", "a/b", "a\\b", "day-1", "", ".", "..", "x" * 121, "a\x01", "a\x85b", "a\u2028b", "a\u202eb", "a\u200bb", "€" * 120, 5])
def test_unsafe_archive_names_skipped(rig, name):
    rig.run(export(archive=[{"name": name, "gpx_gz": gz64()}, {"name": "ok", "gpx_gz": gz64()}]))
    assert rig.names() == ["day-abc_1-0.gpx", "ok.gpx"]


@pytest.mark.parametrize("blob", ["!!notbase64", 7, None, base64.b64encode(b"plain").decode(),
                                  base64.b64encode(gzip.compress(b"", mtime=0)).decode(),
                                  base64.b64encode(gzip.compress(b"abc", mtime=0)[:-6]).decode()])
def test_bad_archive_payloads_skipped(rig, blob):
    rig.run(export(archive=[{"name": "bad", "gpx_gz": blob}, "junk", {"name": "ok", "gpx_gz": gz64()}]))
    assert rig.names() == ["day-abc_1-0.gpx", "ok.gpx"]


def test_oversized_archive_file_skipped(rig, monkeypatch):
    monkeypatch.setattr(fetch_day, "MAX_GPX_BYTES", 10)
    rig.run(export(archive=[{"name": "big", "gpx_gz": gz64(b"x" * 100000)}, {"name": "ok", "gpx_gz": gz64(b"<gpx/>")}]))
    assert rig.names() == ["day-abc_1-0.gpx", "ok.gpx"]


def test_cache_dir_is_created_and_the_token_is_never_printed(rig, capsys):
    rig.cache = rig.cache.parent / "deeper" / "c.gz"
    rig.run(export())
    assert rig.cache.exists() and "tok" not in capsys.readouterr().out.replace("token", "")


@pytest.mark.parametrize("body", [{"parts": "x"}, {"archive": {}}, {"imported": "yes"}, {"decisions": 3}, [1],
                                  {"missing": "a"}, {"missing": [1]}, {"removed": "a"}, {"removed": [1]}, {"off_map": -1}, {"off_map": True}, {"off_map": 1.5}, {"off_map": "2"}])
def test_parse_export_rejects_wrong_types(body):
    with pytest.raises(ValueError):
        fetch_day.parse_export(json.dumps(body).encode())


def test_parse_export_defaults_and_priority():
    assert fetch_day.parse_export(b'{"priority":["a"]}') == {
        "priority": ["a"], "parts": [], "archive": [], "decisions": [], "imported": False, "missing": [], "off_map": 0,
        "removed": [], "names": []}
    with pytest.raises(ValueError):
        fetch_day.parse_export(b'{"parts":[')


def test_removed_tracks_are_written_for_the_build(rig):
    removed = rig.dec.with_name("removed.json")
    rig.run(export(removed=["Old day", "day-abc_1-1"]))
    assert json.loads(removed.read_text()) == ["Old day", "day-abc_1-1"]
    assert rig.run(down) == "cached"  # the cached export keeps them
    assert json.loads(removed.read_text()) == ["Old day", "day-abc_1-1"]
    rig.run(export())  # a day server that is not updated yet
    assert json.loads(removed.read_text()) == []
    rig.cache.unlink()
    (rig.legacy / "a.gpx").write_text("x")
    assert rig.run(down) == "none" and not removed.exists()


def archive_of(n):
    return [{"name": f"t{i}", "gpx_gz": gz64(b"<gpx>%d</gpx>" % i)} for i in range(n)]


def test_a_live_export_with_an_empty_archive_is_refused_and_never_cached(rig, capsys):
    rig.run(export(archive=archive_of(4)))
    before = rig.cache.read_bytes()
    capsys.readouterr()
    assert rig.run(export(archive=[])) == "cached"
    assert len(rig.names()) == 5 and "t3.gpx" in rig.names()
    assert rig.cache.read_bytes() == before
    assert "no usable archive" in capsys.readouterr().out


def test_a_live_archive_under_half_the_cached_one_is_refused(rig):
    rig.run(export(archive=archive_of(4)))
    before = rig.cache.read_bytes()
    assert rig.run(export(archive=archive_of(1))) == "cached"
    assert rig.cache.read_bytes() == before and "t3.gpx" in rig.names()


def test_a_live_archive_of_three_against_four_is_taken_and_cached(rig):
    rig.run(export(archive=archive_of(4)))
    before = rig.cache.read_bytes()
    assert rig.run(export(archive=archive_of(3))) == "live"
    assert "t3.gpx" not in rig.names() and rig.cache.read_bytes() != before


def test_a_refused_empty_archive_with_no_cache_is_no_archive(rig):
    (rig.legacy / "a.gpx").write_text("x")  # the repository archive must not stand in for an imported one
    rig.out.mkdir(parents=True)
    (rig.out / "day-old.gpx").write_text("old")
    with pytest.raises(fetch_day.NoArchive, match="refused"):
        rig.run(export(archive=[]))
    assert rig.names() == ["day-old.gpx"] and not rig.cache.exists()


def test_skipped_archive_items_are_counted_in_the_log(rig, capsys):
    rig.run(export(archive=archive_of(2) + [{"name": "../x", "gpx_gz": gz64()}]))
    assert "1 archive items skipped" in capsys.readouterr().out


def test_no_archive_message_says_what_happened(rig):
    rig.legacy.rmdir()
    with pytest.raises(fetch_day.NoArchive, match="repository"):
        rig.run(down)


def test_main_no_archive_message_comes_from_the_cause(monkeypatch, capsys, main_rig):
    monkeypatch.setattr(fetch_day, "no_redirect_open", opener_for(export(archive=[])))
    with pytest.raises(SystemExit):
        fetch_day.main()
    out = capsys.readouterr().out
    assert "refused" in out and "unreachable" not in out


def test_the_workflow_always_removes_the_plaintext_export_after_saving():
    lines = (fetch_day.REPO / ".github/workflows/tiles.yml").read_text().splitlines()
    starts = [(i, l.split("- name:", 1)[1].strip()) for i, l in enumerate(lines) if l.startswith("      - name:")]
    names = [n for _, n in starts]
    assert names.index("Remove the plaintext day export") > names.index("Save the day export") \
        > names.index("Encrypt the day export for the cache")
    k = names.index("Remove the plaintext day export")
    end = starts[k + 1][0] if k + 1 < len(starts) else len(lines)
    block = "\n".join(lines[starts[k][0]:end])
    assert "if: always()" in block and "rm -f build/day-export-cache.json.gz" in block


def test_the_resort_list_is_made_before_the_steps_that_read_it():
    # fetch_lifts and fetch_runs read frontend/public/map_data.json, which merge.py writes,
    # and merge.py lists resorts from build/gpx, which the day step writes.
    lines = (fetch_day.REPO / ".github/workflows/tiles.yml").read_text().splitlines()
    names = [l.split("- name:", 1)[1].strip() for l in lines if l.startswith("      - name:")]
    resorts = names.index("Resort list")
    assert names.index("Tracks from the day server (archive and visitors)") < resorts
    assert resorts < names.index("Lifts from OpenSkiData")
    assert resorts < names.index("Runs from OpenSkiData")
    assert resorts < names.index("Build and publish")


def test_an_unrelated_value_error_mentioning_archive_is_not_a_refusal(rig, monkeypatch):
    (rig.legacy / "a.gpx").write_text("x")

    def boom(raw):
        raise ValueError("bad archive header")
    monkeypatch.setattr(fetch_day, "parse_export", boom)
    assert rig.run(export()) == "none"  # falls back like any failed fetch, no NoArchive
    assert rig.names() == ["a.gpx"]


def test_a_deliberate_clean_out_is_accepted_and_cached(rig):
    rig.run(export(archive=archive_of(10)))
    assert rig.run(export(archive=archive_of(2), off_map=8)) == "live"
    assert "t5.gpx" not in rig.names() and "t1.gpx" in rig.names()


def test_a_degraded_export_with_few_off_the_map_is_still_refused(rig):
    rig.run(export(archive=archive_of(10)))
    before = rig.cache.read_bytes()
    assert rig.run(export(archive=archive_of(2), off_map=1)) == "cached"
    assert rig.cache.read_bytes() == before and "t9.gpx" in rig.names()


def test_the_cached_export_of_the_old_shape_still_loads(rig):
    rig.run(export())
    cached = fetch_day.load_cache(rig.cache)
    assert cached[0]["off_map"] == 0 and cached[0]["missing"] == []


def test_a_missing_list_prints_a_workflow_warning(rig, capsys):
    rig.run(export(missing=["a", "b", "c", "d", "e", "f"]))
    assert "::warning::day export: 6 archive tracks have no readable original: a, b, c, d, e" in capsys.readouterr().out


def test_an_empty_missing_list_prints_no_warning(rig, capsys):
    rig.run(export(missing=[]))
    assert "::warning" not in capsys.readouterr().out


def test_tracks_binned_long_ago_do_not_mask_a_degraded_export(rig):
    rig.run(export(archive=archive_of(10), off_map=20))
    before = rig.cache.read_bytes()
    assert rig.run(export(archive=archive_of(2), off_map=20)) == "cached"  # 8 originals lost; off_map did not rise
    assert rig.cache.read_bytes() == before and "t9.gpx" in rig.names()


def test_a_fresh_clean_out_on_top_of_older_ones_is_accepted(rig):
    rig.run(export(archive=archive_of(10), off_map=5))
    assert rig.run(export(archive=archive_of(2), off_map=13)) == "live"


def test_approved_names_are_written_and_bad_ones_dropped(rig):
    good = {"area": "a1", "name": "Síkfőkút", "lat": 47.9, "lon": 20.4}
    rig.run({"parts": [part()], "names": [good, {**good, "name": "Second"}, {**good, "area": "../x"}, 5,
                                          {**good, "area": "b", "lat": "x"}, {**good, "area": "c", "name": "a\nb"}]})
    names = rig.dec.with_name("area_names.json")
    assert json.loads(names.read_text()) == [good]
    rig.run({"parts": [part()]})  # an older server
    assert json.loads(names.read_text()) == []

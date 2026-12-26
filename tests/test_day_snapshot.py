import json
import os
import shutil
import sqlite3
import stat
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from day.snapshot import snapshot
from tests.test_day_store import SECRET, Clock, result
from day.store import DayStore

REPO = Path(__file__).resolve().parent.parent
PULL = REPO / "day" / "deploy" / "backup" / "skimap-backup-pull.sh"


def _store(tmp_path):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, clock=Clock())


def _upload(s, body=b"<gpx>a</gpx>"):
    a = s.create_account("1.1.1.1")
    return a, s.add_upload(a, "1.1.1.1", body, result(2))


def test_snapshot_copies_the_database_and_originals(tmp_path):
    s = _store(tmp_path)
    _, up = _upload(s)
    info = snapshot(tmp_path / "data", tmp_path / "snap")
    db = sqlite3.connect(tmp_path / "snap" / "day.db")
    assert db.execute("select count(*) from uploads").fetchone()[0] == 1
    assert db.execute("select count(*) from parts").fetchone()[0] == 2
    assert os.listdir(tmp_path / "snap" / "originals") == [up["id"] + ".gpx.gz"]
    assert info["uploads"] == 1 and info["parts"] == 2 and info["originals"] == 1
    assert json.loads((tmp_path / "snap" / "SNAPSHOT.json").read_text())["uploads"] == 1


def test_snapshot_sees_rows_still_in_the_write_ahead_log(tmp_path):
    s = _store(tmp_path)  # the store keeps its connection open, so its writes sit in day.db-wal
    _upload(s)
    _upload(s, b"<gpx>b</gpx>")
    assert snapshot(tmp_path / "data", tmp_path / "snap")["uploads"] == 2


def test_snapshot_files_are_readable_by_the_backup_group_only(tmp_path):
    s = _store(tmp_path)
    _, up = _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    for p in [tmp_path / "snap" / "day.db", tmp_path / "snap" / "originals" / (up["id"] + ".gpx.gz")]:
        assert stat.S_IMODE(p.stat().st_mode) == 0o640


def test_a_deleted_upload_leaves_the_next_snapshot(tmp_path):
    s = _store(tmp_path)
    a, up = _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    s.delete_upload(up["id"], a)
    info = snapshot(tmp_path / "data", tmp_path / "snap")
    assert os.listdir(tmp_path / "snap" / "originals") == [] and info["uploads"] == 0


def test_an_unchanged_original_is_not_copied_again(tmp_path):
    s = _store(tmp_path)
    _, up = _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    f = tmp_path / "snap" / "originals" / (up["id"] + ".gpx.gz")
    before = f.stat().st_ino
    snapshot(tmp_path / "data", tmp_path / "snap")
    assert f.stat().st_ino == before


def test_no_database_raises_and_leaves_the_last_snapshot(tmp_path):
    s = _store(tmp_path)
    _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    with pytest.raises(FileNotFoundError):
        snapshot(tmp_path / "missing", tmp_path / "snap")
    assert (tmp_path / "snap" / "day.db").exists()


# --- the homeserver's pull script, run against a local folder in place of the VM ---

needs_rsync = pytest.mark.skipif(not shutil.which("rsync"), reason="rsync not installed")


def _pull(tmp_path, src, **env):
    e = {**os.environ, "SKIMAP_BACKUP_SOURCE": str(src) + "/", "SKIMAP_BACKUP_DIR": str(tmp_path / "home"), **env}
    return subprocess.run(["bash", str(PULL)], env=e, capture_output=True, text=True)


@needs_rsync
def test_pull_keeps_dated_copies_and_points_latest_at_the_newest(tmp_path):
    s = _store(tmp_path)
    _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    r1 = _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-01T0340Z")
    assert r1.returncode == 0, r1.stderr
    _upload(s, b"<gpx>b</gpx>")
    snapshot(tmp_path / "data", tmp_path / "snap")
    r2 = _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-02T0340Z")
    assert r2.returncode == 0, r2.stderr
    home = tmp_path / "home"
    assert sorted(p.name for p in home.iterdir()) == ["2026-12-01T0340Z", "2026-12-02T0340Z", "latest"]
    assert os.readlink(home / "latest") == "2026-12-02T0340Z"
    assert len(os.listdir(home / "2026-12-01T0340Z" / "originals")) == 1
    assert len(os.listdir(home / "latest" / "originals")) == 2
    # an original both copies hold is stored once (hard link)
    first = next((home / "2026-12-01T0340Z" / "originals").iterdir())
    assert first.stat().st_nlink == 2


@needs_rsync
def test_pull_refuses_a_stale_snapshot_and_keeps_latest(tmp_path):
    s = _store(tmp_path)
    _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    assert _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-01T0340Z").returncode == 0
    info = json.loads((tmp_path / "snap" / "SNAPSHOT.json").read_text())
    info["time"] = time.time() - 3 * 86400
    (tmp_path / "snap" / "SNAPSHOT.json").write_text(json.dumps(info))
    r = _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-02T0340Z")
    assert r.returncode != 0 and "old" in r.stderr
    assert os.readlink(tmp_path / "home" / "latest") == "2026-12-01T0340Z"
    assert not any(p.name.startswith("2026-12-02") for p in (tmp_path / "home").iterdir())


@needs_rsync
def test_pull_prunes_old_copies_but_keeps_the_newest_three(tmp_path):
    s = _store(tmp_path)
    _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    for d in range(1, 6):
        assert _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP=f"2026-12-0{d}T0340Z",
                     SKIMAP_BACKUP_KEEP=str(3)).returncode == 0
    names = sorted(p.name for p in (tmp_path / "home").iterdir())
    assert names == ["2026-12-03T0340Z", "2026-12-04T0340Z", "2026-12-05T0340Z", "latest"]


@needs_rsync
def test_pull_refuses_a_snapshot_missing_originals_and_keeps_latest(tmp_path):
    s = _store(tmp_path)
    _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    assert _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-01T0340Z").returncode == 0
    # the VM's originals folder vanished: the next snapshot mirrors that
    shutil.rmtree(tmp_path / "data" / "originals")
    (tmp_path / "data" / "originals").mkdir()
    snapshot(tmp_path / "data", tmp_path / "snap")
    r = _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-02T0340Z")
    assert r.returncode != 0 and "original" in r.stderr
    assert os.readlink(tmp_path / "home" / "latest") == "2026-12-01T0340Z"
    assert len(os.listdir(tmp_path / "home" / "latest" / "originals")) == 1


def _archive_store(tmp_path):
    from day.archive import import_archive
    s = _store(tmp_path)
    root = tmp_path / "tracks"
    (root / "raw" / "all").mkdir(parents=True)
    (root / "raw" / "all" / "A.gpx").write_bytes((REPO / "tests" / "fixtures" / "day" / "one_run.gpx").read_bytes())
    import_archive(s, root)
    return s


def test_snapshot_copies_archive_originals(tmp_path):
    s = _archive_store(tmp_path)
    info = snapshot(tmp_path / "data", tmp_path / "snap")
    assert info["tracks"] == 1 and json.loads((tmp_path / "snap" / "SNAPSHOT.json").read_text())["tracks"] == 1
    (orig,) = s._db.execute("select orig from tracks").fetchone()
    assert os.listdir(tmp_path / "snap" / "originals") == [orig + ".gpx.gz"]


def test_snapshot_of_an_older_database_has_no_tracks_count(tmp_path):
    (tmp_path / "data").mkdir()
    db = sqlite3.connect(tmp_path / "data" / "day.db")
    db.executescript("create table uploads(id text); create table parts(id text);")
    db.commit()
    db.close()
    assert "tracks" not in snapshot(tmp_path / "data", tmp_path / "snap")


@needs_rsync
def test_pull_refuses_a_snapshot_missing_an_archive_original(tmp_path):
    s = _archive_store(tmp_path)
    snapshot(tmp_path / "data", tmp_path / "snap")
    assert _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-01T0340Z").returncode == 0
    (orig,) = s._db.execute("select orig from tracks").fetchone()
    os.remove(tmp_path / "data" / "originals" / (orig + ".gpx.gz"))
    snapshot(tmp_path / "data", tmp_path / "snap")
    r = _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-02T0340Z")
    assert r.returncode != 0 and "original" in r.stderr
    assert os.readlink(tmp_path / "home" / "latest") == "2026-12-01T0340Z"


@pytest.fixture
def site():
    """Stands in for the day server: `asked` holds (authorization, body) of each report, `status` is its answer."""
    class H(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            srv.asked.append((self.headers["Authorization"], json.loads(body)))
            self.send_response(srv.status)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def log_message(self, *a):
            pass

    srv = HTTPServer(("127.0.0.1", 0), H)
    srv.asked, srv.status = [], 204
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv
    srv.shutdown()
    srv.server_close()


def _report_env(site):
    return {"SKIMAP_BACKUP_REPORT_TOKEN": "tok" * 6, "SKIMAP_BACKUP_REPORT_URL": f"http://127.0.0.1:{site.server_port}/day/backup",
            "NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"}


@needs_rsync
def test_pull_reports_the_copies_it_keeps(tmp_path, site):
    s = _store(tmp_path)
    _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    (tmp_path / "home" / "2026-notes").mkdir(parents=True)  # not a copy
    assert _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-01T0340Z").returncode == 0
    assert site.asked == []  # no token, no report
    r = _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-02T0340Z", **_report_env(site))
    assert r.returncode == 0, r.stderr
    assert site.asked == [("Bearer " + "tok" * 6, {"copies": ["2026-12-01T0340Z", "2026-12-02T0340Z"]})]


@needs_rsync
def test_a_refused_report_does_not_fail_the_backup(tmp_path, site):
    s = _store(tmp_path)
    _upload(s)
    snapshot(tmp_path / "data", tmp_path / "snap")
    site.status = 401
    r = _pull(tmp_path, tmp_path / "snap", SKIMAP_BACKUP_STAMP="2026-12-01T0340Z", **_report_env(site))
    assert r.returncode == 0 and "was not told" in r.stderr
    assert os.readlink(tmp_path / "home" / "latest") == "2026-12-01T0340Z"


@needs_rsync
def test_a_failed_pull_reports_nothing(tmp_path, site):
    (tmp_path / "snap").mkdir()
    assert _pull(tmp_path, tmp_path / "snap", **_report_env(site)).returncode != 0
    assert site.asked == []

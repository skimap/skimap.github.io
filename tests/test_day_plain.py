"""What the day server keeps of a recording: the route, the heights and the times, and nothing else that was in the file."""
import gzip
import os
import random
from pathlib import Path

import pytest

from day.clean import clean_day
from day.fingerprint import fingerprint
from day.gpx import parse_gpx, plain_gpx
from day.store import DayStore
from tests.test_day_server import GPX, ec_k, env, rsa_k, signed_in  # noqa: F401
from tests.test_day_shortcut import make_key, person, send, world  # noqa: F401

FIX = Path(__file__).parent / "fixtures" / "day"
PRIVATE = (b"Anna Minta", b"anna@example.com", b"my knee hurts", b"<gpxtpx:hr>", b">171<", b"SecretWatch")


def telling(gpx=GPX):
    """The recording as an app may write it: with who it was, a note, a pulse and the watch."""
    gpx = gpx.replace(b"<trk>", b'<metadata><author><name>Anna Minta</name><email id="anna" domain="example.com"/></author>'
                                b"<desc>anna@example.com my knee hurts</desc></metadata><trk>", 1)
    gpx = gpx.replace(b"</time></trkpt>", b'</time><extensions><gpxtpx:TrackPointExtension xmlns:gpxtpx="x"><gpxtpx:hr>171</gpxtpx:hr>'
                                          b"</gpxtpx:TrackPointExtension></extensions></trkpt>")
    return gpx.replace(b'creator="siterkep fixtures"', b'creator="SecretWatch"')


def kept(store):
    return [gzip.decompress(Path(store._originals, n).read_bytes()) for n in sorted(os.listdir(store._originals))]


@pytest.mark.parametrize("path", sorted(FIX.glob("*.gpx")), ids=lambda p: p.stem)
def test_nothing_the_server_reads_is_lost(path):
    read = parse_gpx(path.read_bytes())
    assert parse_gpx(plain_gpx(read)) == read


def test_odd_numbers_and_times_survive_exactly():
    rnd = random.Random(5)
    points = [(rnd.uniform(-90, 90), rnd.uniform(-180, 180), rnd.uniform(-500, 9000), 1.77e9 + i + rnd.random()) for i in range(500)]
    points += [(1e-7, -1e-7, 0.0, 1.78e9), (47.0, 12.0, 2000.0, 1.78e9 + 0.123), (90.0, -180.0, -500.0, 1.78e9 + 1.5)]
    read = [points[:300], points[300:]]
    assert parse_gpx(plain_gpx(read)) == read


def test_a_plain_file_is_not_larger_than_the_one_that_came():
    assert len(plain_gpx(parse_gpx(GPX))) <= len(GPX)


def test_an_upload_keeps_the_route_and_not_who_it_was(env, ec_k):  # noqa: F811
    api, store, _ = env
    token = signed_in(api, ec_k, b"c" * 16)
    body = telling()
    assert all(p in body for p in PRIVATE)
    assert api.call("POST", "/day/uploads", raw=body, token=token)[0] == 201
    (file,) = kept(store)
    assert not [p for p in PRIVATE if p in file]
    assert parse_gpx(file) == parse_gpx(body)
    assert api.call("POST", "/day/uploads", raw=body, token=token)[:2] == (409, {"error": "duplicate"})


def test_the_shortcut_keeps_no_more(world):  # noqa: F811
    api, store, _ = world
    key = make_key(api, person(store)[1])
    assert "added" in send(api, key, telling())
    assert not [p for p in PRIVATE if p in kept(store)[0]]


@pytest.fixture
def old(tmp_path):
    """A store with one day as older versions kept it, one that cannot be read, and an archive track."""
    store = DayStore(str(tmp_path / "data"), b"s" * 32, set())
    account = store.create_account("1.1.1.1")
    cleaned = clean_day(parse_gpx(telling()))
    up = store.add_upload(account, "1.1.1.1", telling(), cleaned)["id"]
    bad = store.add_upload(account, "1.1.1.1", b"<gpx>x</gpx>", {**cleaned, "start": 5, "starts": [5] * len(cleaned["parts"])})["id"]
    store.add_archive_track(telling((FIX / "lift_and_runs.gpx").read_bytes()), "raw/all/a.gpx", True)
    yield store, account, up, bad
    store.close()


def read(store, upload):
    return gzip.decompress(Path(store._original_path(upload)).read_bytes())


def test_days_stored_before_lose_the_rest_too(old, caplog):
    store, account, up, bad = old
    before, days = parse_gpx(read(store, up)), store.uploads_of(account)
    assert store.strip_originals() == 1
    assert not [p for p in PRIVATE if p in read(store, up)]
    assert parse_gpx(read(store, up)) == before and store.uploads_of(account) == days
    assert read(store, bad) == b"<gpx>x</gpx>" and "1 upload" in caplog.text
    assert sum(b"SecretWatch" in f for f in kept(store)) == 1  # the archive's files are the owner's, and stay as they are
    assert not [n for n in os.listdir(store._originals) if n.endswith(".tmp")]
    # the duplicate check knows the file by what is kept now
    value = store._fp_value("file", fingerprint(read(store, up), clean_day(before)).file)
    assert store._db.execute("select value from fingerprints where upload=? and kind='file'", (up,)).fetchall() == [(value,)]
    changed = os.stat(store._original_path(up)).st_mtime_ns
    assert store.strip_originals() == 0 and os.stat(store._original_path(up)).st_mtime_ns == changed


def test_a_day_deleted_meanwhile_does_not_come_back(old, monkeypatch):
    store, account, up, _ = old
    import day.store as module

    def deleted_first(segments):
        store.delete_upload(up, account)
        return plain_gpx(segments)
    monkeypatch.setattr(module, "plain_gpx", deleted_first)
    assert store.strip_originals() == 0
    assert not os.path.exists(store._original_path(up))

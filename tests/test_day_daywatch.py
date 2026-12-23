"""The "your day is on the map" watch: what waits, what a new map version holds, and who is pushed."""
import json

import pytest

from day.daywatch import DayWatch
from day.nightly import MAX_DESCENTS, fetch_descents
from day.store import DayStore
from tests.test_day_store import SECRET, fresh, result

A, B, C = ("https://fcm.googleapis.com/" + c for c in "abc")


class Map:
    """A live map a test changes; records what the watch read and sent."""

    def __init__(self, store):
        self.store, self.version, self.names = store, "v1", []
        self.manifests, self.reads, self.sent = 0, [], []

    def manifest(self):
        self.manifests += 1
        return None if self.version is None else {"version": self.version, "descents": f"v/{self.version}/descents.json"}

    def descents(self, path):
        self.reads.append(path)
        return self.names

    def holds(self, *ups, version="v2"):
        self.version = version
        self.names = ["2024_01_01.gpx"] + [f"day-{u['id']}-{n}.gpx" for u in ups for n in range(u["parts"])]

    def tick(self):
        # a new watch every time: nothing may live outside the store
        return DayWatch(self.store, self.manifest, self.descents, self.sent.append).tick()


@pytest.fixture
def store(tmp_path):
    s = DayStore(str(tmp_path / "data"), SECRET, {"owner1"})
    yield s
    s.close()


@pytest.fixture
def mp(store):
    return Map(store)


def person(store, *endpoints):
    account = store.create_account("1.1.1.1")
    for e in endpoints:
        store.add_day_push(account, e)
    return account


def upload(store, account):
    return store.add_upload(account, "1.1.1.1", fresh(), result())


def test_an_upload_waits_until_a_map_holds_it(store, mp):
    up = upload(store, person(store, A))
    assert store.waiting_uploads() == [up["id"]]
    assert mp.tick() == 0
    assert store.waiting_uploads() == [up["id"]] and mp.sent == []
    mp.holds(up)
    assert mp.tick() == 1
    assert mp.sent == [[A]] and mp.reads[-1] == "v/v2/descents.json"
    assert store.take_push(A) == ["day:" + up["id"]]
    assert store.waiting_uploads() == []


def test_many_days_of_one_person_are_one_note_and_one_push_per_device(store, mp):
    a, b = person(store, A, B), person(store, C)
    mine = [upload(store, a) for _ in range(3)]
    theirs = upload(store, b)
    mp.holds(*mine, theirs)
    assert mp.tick() == 3
    assert [sorted(s) for s in mp.sent] == [[A, B, C]]
    assert store.take_push(A) == ["days"] == store.take_push(B)
    assert store.take_push(C) == ["day:" + theirs["id"]]


def test_the_same_version_is_read_once(store, mp):
    upload(store, person(store, A))
    mp.tick()
    mp.tick()
    assert len(mp.reads) == 1
    mp.version = "v2"
    mp.tick()
    assert len(mp.reads) == 2


def test_nothing_waiting_means_nothing_is_fetched(mp):
    assert mp.tick() == 0
    assert mp.manifests == 0 and mp.reads == []


@pytest.mark.parametrize("gone", [
    lambda s, a, u: s.delete_upload(u["id"], a),
    lambda s, a, u: s.delete_account(a),
    lambda s, a, u: (s.track_action("owner1", "day-" + u["id"], "bin", {}), s.empty_bin("owner1")),
])
def test_a_deleted_upload_stops_waiting(store, mp, gone):
    a = person(store, A)
    up = upload(store, a)
    gone(store, a, up)
    assert store.waiting_uploads() == []


@pytest.mark.parametrize("leave", [
    lambda s, a, u: s.delete_upload(u["id"], a),
    lambda s, a, u: s.delete_account(a),
])
def test_staff_days_that_are_binned_stop_waiting(store, leave):
    store._editors.add(a := person(store, A))
    up = upload(store, a)
    leave(store, a, up)
    assert store.waiting_uploads() == []


@pytest.mark.parametrize("hide,show", [
    (lambda s, a, u: s.set_user_hidden(u["id"], a, True), lambda s, a, u: s.set_user_hidden(u["id"], a, False)),
    (lambda s, a, u: s.track_action("owner1", "day-" + u["id"], "bin", {}),
     lambda s, a, u: s.track_action("owner1", "day-" + u["id"], "restore", {})),
    (lambda s, a, u: s._db.execute("update parts set hidden=1 where upload=?", (u["id"],)),
     lambda s, a, u: s._db.execute("update parts set hidden=0 where upload=?", (u["id"],))),
])
def test_a_day_off_the_map_is_not_pushed_until_it_is_back(store, mp, hide, show):
    a = person(store, A)
    up = upload(store, a)
    hide(store, a, up)
    mp.holds(up)  # a map built before the day was taken off
    assert mp.tick() == 0
    assert store.waiting_uploads() == [up["id"]] and store.take_push(A) == []
    show(store, a, up)
    mp.holds(up, version="v3")
    assert mp.tick() == 1


@pytest.mark.parametrize("broken", ["manifest", "descents", "shape"])
def test_a_failed_read_changes_nothing_and_is_tried_again(store, mp, broken):
    up = upload(store, person(store, A))
    mp.holds(up)
    names = mp.names
    if broken == "manifest":
        mp.version = None
    elif broken == "descents":
        mp.names = None
    else:
        mp.manifest = lambda: {"version": "v2"}
    assert mp.tick() == 0
    assert store.waiting_uploads() == [up["id"]] and store.get_meta("day_watch") is None and mp.sent == []
    mp.version, mp.names = "v2", names
    mp.__dict__.pop("manifest", None)
    assert mp.tick() == 1


def test_without_a_device_the_row_goes_and_nothing_is_sent(store, mp):
    up = upload(store, person(store))
    mp.holds(up)
    assert mp.tick() == 0
    assert store.waiting_uploads() == [] and mp.sent == []


def test_tick_never_raises_and_logs_the_type_only(store, mp, capsys):
    upload(store, person(store, A))

    def boom():
        raise RuntimeError("secret detail")

    mp.manifest = boom
    assert mp.tick() == 0
    err = capsys.readouterr().err
    assert "RuntimeError" in err and "secret" not in err


class Body:
    def __init__(self, data):
        self.data = data

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self, n=-1):
        return self.data if n < 0 else self.data[:n]


def fetched(data):
    return fetch_descents("https://tiles.example/d.json", opener=lambda req, timeout: Body(data))


def test_descents_are_read_as_their_file_names_only():
    doc = [{"id": 0, "file": "day-x-0.gpx", "prof": [[0, 1.0, 2]]}, {"id": 1, "file": "a.gpx"}]
    assert fetched(json.dumps(doc).encode()) == ["day-x-0.gpx", "a.gpx"]


@pytest.mark.parametrize("data", [b"", b"[{", b"{}", b'"x"', b"<html>"])
def test_a_broken_descents_file_is_none(data):
    assert fetched(data) is None


def test_descents_over_the_size_limit_are_refused():
    assert MAX_DESCENTS == 40 * 1024 * 1024
    assert fetched(b"[" + b" " * MAX_DESCENTS + b"]") is None

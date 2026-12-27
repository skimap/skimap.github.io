"""The "map is old" warning: the watch, the queue of what a push was about, and its route."""
import time
from datetime import datetime, timezone

import pytest

from day import server as day_server
from day.builds import BuildError, Builds
from day.mapwatch import MapWatch
from day.store import DayStore
from tests.test_day_builds import Fake, run
from tests.test_day_server import EPUSH, FakePusher, ec_k, env, rsa_k  # noqa: F401 (fixtures)

H = 3600
NOW = datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc).timestamp()


def built(hours_ago, **more):
    at = datetime.fromtimestamp(NOW - hours_ago * H, timezone.utc)
    return {"built": at.strftime("%Y-%m-%dT%H:%M:%SZ"), **more}


class FakeHealth:
    def __init__(self):
        self.state, self.since = "ok", None

    def health(self, since):
        self.since = since
        if isinstance(self.state, Exception):
            raise self.state
        return self.state


class Map:
    """A watch over a manifest and build health that a test changes."""

    def __init__(self, store):
        self.store, self.builds, self.manifest, self.sent = store, FakeHealth(), built(1), []

    def watch(self):
        return MapWatch(self.store, self.builds, lambda: self.manifest, self.sent.append, clock=lambda: NOW)

    def tick(self):
        return self.watch().tick()  # a new one every time: nothing may live outside the store


@pytest.fixture
def store(tmp_path):
    s = DayStore(str(tmp_path / "data"), b"s" * 32, {"owner1", "owner2"})
    yield s
    s.close()


@pytest.fixture
def mp(store):
    return Map(store)


def test_old_means_more_than_26_hours(mp):
    mp.manifest = built(26)
    assert mp.tick() is None
    mp.manifest = built(26.01)
    assert mp.tick() == "map_old"


def test_one_push_per_incident_across_restarts(mp):
    mp.manifest = built(30)
    assert [mp.tick(), mp.tick(), mp.tick()] == ["map_old", None, None]
    assert mp.sent == ["map_old"]


def test_old_then_failed_is_one_incident(mp):
    mp.manifest = built(30)
    mp.tick()
    mp.builds.state = "failed"
    assert mp.tick() is None
    assert mp.sent == ["map_old"]


def test_a_failed_build_warns_before_the_map_is_old(mp):
    mp.builds.state = "failed"
    assert mp.tick() == "map_failed"
    mp.manifest = built(30)
    assert mp.tick() is None
    assert mp.sent == ["map_failed"]


def test_recovery_sends_once_and_a_new_incident_warns_again(mp):
    mp.manifest = built(30)
    mp.tick()
    mp.manifest, mp.builds.state = built(1), "failed"
    assert mp.tick() is None  # still failing
    mp.builds.state = "ok"
    assert [mp.tick(), mp.tick()] == ["map_ok", None]
    mp.manifest = built(30)
    assert mp.tick() == "map_old"
    assert mp.sent == ["map_old", "map_ok", "map_old"]


@pytest.mark.parametrize("manifest", [None, {}, {"built": "yesterday"}, {"built": 5}])
def test_an_unreadable_manifest_is_silent(mp, manifest):
    mp.manifest, mp.builds.state = manifest, "failed"
    assert mp.tick() is None
    assert mp.sent == []
    mp.manifest = built(30)
    mp.tick()
    mp.manifest, mp.builds.state = manifest, "ok"
    assert mp.tick() is None  # nor does it end an incident
    assert mp.sent == ["map_failed"]


@pytest.mark.parametrize("unknown", [None, BuildError(502, "github_failed"), BuildError(503, "no_token")])
def test_without_build_health_the_age_decides(mp, unknown):
    mp.builds.state = unknown
    assert mp.tick() is None
    mp.manifest = built(30)
    assert mp.tick() == "map_old"
    mp.manifest = built(1)
    assert mp.tick() == "map_ok"


@pytest.mark.parametrize("unknown", [None, BuildError(502, "github_failed")])
def test_without_build_health_a_failure_stays_open(mp, unknown):
    mp.builds.state = "failed"
    mp.tick()
    mp.builds.state = unknown
    assert mp.tick() is None
    mp.builds.state = "ok"
    assert mp.tick() == "map_ok"


def test_a_paused_old_map_still_warns_once(mp):
    mp.manifest = built(48, paused="2026-12-22T10:00:00Z")
    assert [mp.tick(), mp.tick()] == ["map_old", None]


def test_nothing_escapes_tick(mp, capsys):
    mp.builds.state = RuntimeError("secret detail")
    assert mp.tick() is None
    err = capsys.readouterr().err
    assert "RuntimeError" in err and "secret" not in err


def test_health_is_asked_since_the_publish_or_the_later_pause(mp):
    mp.manifest = built(5)
    mp.tick()
    assert mp.builds.since == NOW - 5 * H
    mp.manifest = built(5, paused=built(2)["built"])
    mp.tick()
    assert mp.builds.since == NOW - 2 * H
    mp.manifest = built(5, paused="soon")
    mp.tick()
    assert mp.builds.since == NOW - 5 * H


def ended(conclusion, hours_ago):
    return run("completed", conclusion, updated=built(hours_ago)["built"])


def with_runs(mp, *runs):
    mp.builds = Builds("t", opener=Fake(runs))


def test_a_skipped_run_after_a_failure_is_not_a_recovery(mp):
    mp.manifest = built(10)
    with_runs(mp, ended("failure", 3))
    assert mp.tick() == "map_failed"
    with_runs(mp, ended("success", 1), ended("failure", 3))  # the gate skipped: same live map
    assert mp.tick() is None
    mp.manifest = built(0.5)  # now a build published
    assert [mp.tick(), mp.tick()] == ["map_ok", None]
    assert mp.sent == ["map_failed", "map_ok"]


def test_putting_an_old_map_back_does_not_wake_an_old_failure(mp):
    with_runs(mp, ended("success", 4), ended("failure", 8))
    mp.manifest = built(20, paused=built(1)["built"])
    assert mp.tick() is None
    assert mp.sent == []


def test_a_put_back_map_does_not_end_a_failure(mp):
    mp.manifest = built(10)
    with_runs(mp, ended("failure", 3))
    assert mp.tick() == "map_failed"
    mp.manifest = built(20, paused=built(1)["built"])  # the older map is put back
    assert mp.tick() is None
    mp.manifest = built(5, paused=built(1)["built"])  # not old, and no failure since the pause
    assert mp.tick() is None
    mp.manifest = built(0.5)  # a real publish clears `paused`
    assert mp.tick() == "map_ok"
    assert mp.sent == ["map_failed", "map_ok"]


def test_every_third_tick():
    ran = []
    job = day_server.every(3, lambda: ran.append(len(ran)))
    for _ in range(7):
        job()
    assert len(ran) == 3


# -- the queue --

A, B = "https://fcm.googleapis.com/a", "https://fcm.googleapis.com/b"


class Clock:
    t = 1_000_000.0

    def __call__(self):
        return self.t


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def q(tmp_path, clock):
    s = DayStore(str(tmp_path / "q"), b"s" * 32, {"owner1", "owner2"}, clock=clock)
    s.add_push("owner1", A)
    s.add_push("owner2", B)
    yield s
    s.close()


def notes(store):
    return store._db.execute("select count(*) from push_notes").fetchone()[0]


def test_a_note_is_queued_for_every_owner_device_and_taken_once(q):
    assert q.queue_push("map_old") == [A, B]
    q.queue_push("map_ok")
    assert q.take_push(A) == ["map_old", "map_ok"]
    assert q.take_push(A) == []
    assert q.take_push(B) == ["map_old", "map_ok"]
    assert q.take_push("https://fcm.googleapis.com/unknown") == []


def test_at_most_ten_notes_per_device(q):
    for i in range(12):
        q.queue_push(f"k{i}")
    assert q.take_push(A) == [f"k{i}" for i in range(2, 12)]


def test_notes_older_than_a_day_are_dropped(q, clock):
    q.queue_push("map_old")
    clock.t += 86400
    q.queue_push("map_ok")
    assert q.take_push(A) == ["map_old", "map_ok"]
    clock.t += 1
    assert q.take_push(B) == ["map_ok"]
    q.queue_push("upload")
    clock.t += 86401
    q.sweep()
    assert notes(q) == 0


@pytest.mark.parametrize("remove", [
    lambda s: s.remove_push("owner1", A),
    lambda s: s.drop_push(A),
    lambda s: s.delete_account("owner1"),
    lambda s: [s.add_push("owner1", f"https://fcm.googleapis.com/n{i}") for i in range(s.MAX_PUSH_PER_OWNER)],
])
def test_notes_go_with_the_subscription(q, remove):
    q.queue_push("map_old")
    remove(q)
    assert q._db.execute("select endpoint from push_notes").fetchall() == [(B,)]


def test_notes_of_a_former_owner_are_dropped_at_start(tmp_path):
    path = str(tmp_path / "data")
    first = DayStore(path, b"s" * 32, {"owner1"})
    first.add_push("owner1", A)
    first.queue_push("map_old")
    first.close()
    second = DayStore(path, b"s" * 32, set())
    assert notes(second) == 0
    second.close()


# -- over HTTP --

def owner_devices(server, store, pusher):
    server.pusher = pusher
    store._owners.add("owner1")
    store.add_push("owner1", EPUSH)


def why(api, endpoint):
    return api.call("POST", "/day/push/why", {"endpoint": endpoint})


def test_why_answers_without_sign_in_and_only_once(env):
    api, store, server = env
    fake = FakePusher()
    owner_devices(server, store, fake)
    server.notify_owners("map_old")
    server.notify_owners("map_ok")  # no throttle
    for _ in range(100):
        if len(fake.sent) == 2:
            break
        time.sleep(0.02)
    assert fake.sent == [EPUSH, EPUSH]
    st, out, h = why(api, EPUSH)
    assert (st, out) == (200, {"kinds": ["map_old", "map_ok"]}) and h["Cache-Control"] == "no-store"
    assert why(api, EPUSH)[:2] == (200, {"kinds": []})
    assert why(api, EPUSH + "other")[:2] == (200, {"kinds": []})
    for bad in ("https://evil.example/x", 5, None):
        assert why(api, bad)[:2] == (400, {"error": "bad_endpoint"})


def test_why_has_the_sign_in_limiter(env):
    api, _, server = env
    server.auth_limiter.hits = 1
    assert why(api, EPUSH)[0] == 200
    st, out, h = why(api, EPUSH)
    assert (st, out) == (429, {"error": "too_many_requests"}) and int(h["Retry-After"]) > 0


def test_an_upload_notice_is_queued_as_upload_and_throttled(env):
    api, store, server = env
    owner_devices(server, store, FakePusher())
    server.notify_new("upload")
    server.notify_new("upload")
    assert why(api, EPUSH)[1] == {"kinds": ["upload"]}


def test_notify_owners_does_not_wait_or_raise(env, capsys):
    _, store, server = env
    fake = FakePusher(delay=2)
    owner_devices(server, store, fake)
    started = time.monotonic()
    server.notify_owners("map_old")
    assert time.monotonic() - started < 1
    server.store = None  # anything going wrong while queueing
    server.notify_owners("map_old")
    server.store = store
    assert "push AttributeError" in capsys.readouterr().err
    assert fake.done.wait(5)


def test_no_push_key_queues_nothing(env):
    _, store, server = env
    owner_devices(server, store, None)
    server.notify_owners("map_old")
    assert store.take_push(EPUSH) == []


def test_a_map_made_from_old_tracks_warns_once_and_ends(mp):
    def exported(hours_before):
        return built(1 + hours_before)["built"]
    mp.manifest = built(1, exported=exported(50))
    assert mp.tick() is None
    mp.manifest = built(1, exported=exported(51))
    assert [mp.tick(), mp.tick()] == ["map_tracks", None]
    mp.manifest = built(1, exported=exported(0))
    assert mp.tick() == "map_ok"

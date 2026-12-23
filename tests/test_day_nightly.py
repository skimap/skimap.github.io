import json
import urllib.error
from datetime import datetime, timezone

import pytest

from day import server
from day.builds import BuildError
from day.nightly import Nightly, fetch_manifest, parse_at
from day.store import DayStore


def at(day, hour, minute):
    return datetime(2026, 12, day, hour, minute, tzinfo=timezone.utc).timestamp()


class Clock:
    def __init__(self, t):
        self.t = t

    def __call__(self):
        return self.t


class FakeBuilds:
    def __init__(self, error=None):
        self.error, self.started = error, []

    def start(self, nightly=False):
        if self.error:
            raise self.error
        self.started.append(nightly)


@pytest.fixture
def store(tmp_path):
    s = DayStore(str(tmp_path / "data"), b"s" * 32, set())
    yield s
    s.close()


def nightly(store, builds, t, manifest=None, **kw):
    clock = Clock(t)
    return Nightly(store, builds, manifest or (lambda: {}), clock=clock, **kw), clock


def test_meta_round_trip(store):
    assert store.get_meta("k") is None
    store.set_meta("k", "1")
    store.set_meta("k", "2")
    assert store.get_meta("k") == "2"


def test_starts_at_its_time_not_before(store):
    b = FakeBuilds()
    n, clock = nightly(store, b, at(23, 2, 16))
    assert n.tick() is False
    clock.t = at(23, 2, 17)
    assert n.tick() is True
    assert b.started == [True]


def test_once_a_night_even_across_a_restart(store):
    b = FakeBuilds()
    n, _ = nightly(store, b, at(23, 2, 17))
    assert n.tick() is True
    assert n.tick() is False
    again, _ = nightly(store, b, at(23, 3, 0))
    assert again.tick() is False
    assert b.started == [True]


@pytest.mark.parametrize("hour, minute", [(12, 0), (6, 17), (0, 0)])
def test_only_inside_the_window(store, hour, minute):
    b = FakeBuilds()
    n, _ = nightly(store, b, at(23, hour, minute))
    assert n.tick() is False
    assert b.started == []


def test_a_window_over_midnight_is_one_night(store):
    b = FakeBuilds()
    n, clock = nightly(store, b, at(23, 23, 0), at="23:00")
    assert n.tick() is True
    clock.t = at(24, 1, 0)
    assert n.tick() is False


@pytest.mark.parametrize("status, code", [(409, "already_running"), (502, "github_failed")])
def test_tries_again_after_a_failed_start(store, status, code):
    b = FakeBuilds(BuildError(status, code))
    n, _ = nightly(store, b, at(23, 2, 17))
    assert n.tick() is False
    b.error = None
    assert n.tick() is True


def test_no_token_does_nothing(store):
    n, _ = nightly(store, FakeBuilds(BuildError(503, "no_token")), at(23, 2, 17))
    assert n.tick() is False
    assert store.get_meta("nightly_started") is None


def test_not_while_the_map_is_paused(store):
    b = FakeBuilds()
    manifest = {"paused": "2026-12-22T10:00:00Z"}
    n, _ = nightly(store, b, at(23, 2, 17), lambda: manifest)
    assert n.tick() is False
    assert b.started == [] and store.get_meta("nightly_started") is None
    del manifest["paused"]
    assert n.tick() is True


def test_an_unreadable_manifest_does_not_stop_it(store):
    b = FakeBuilds()
    n, _ = nightly(store, b, at(23, 2, 17), lambda: None)
    assert n.tick() is True


def test_a_new_night_starts_again(store):
    b = FakeBuilds()
    n, clock = nightly(store, b, at(23, 2, 17))
    n.tick()
    clock.t = at(24, 2, 20)
    assert n.tick() is True
    assert b.started == [True, True]


def test_nothing_escapes_tick(store, capsys):
    n, _ = nightly(store, FakeBuilds(RuntimeError("secret detail")), at(23, 2, 17))
    assert n.tick() is False
    err = capsys.readouterr().err
    assert "RuntimeError" in err and "secret" not in err


class Resp:
    def __init__(self, body):
        self.body = body

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def test_fetch_manifest():
    seen = []

    def opener(req, timeout=None):
        seen.append((req, timeout))
        return Resp(json.dumps({"version": "v"}).encode())

    assert fetch_manifest("https://x/latest.json", opener) == {"version": "v"}
    (req, timeout), = seen
    assert req.full_url == "https://x/latest.json" and timeout
    assert req.get_header("User-agent").startswith("siterkep")


def test_fetch_manifest_is_none_on_any_failure():
    def down(req, timeout=None):
        raise urllib.error.URLError("down")

    assert fetch_manifest("https://x/latest.json", down) is None
    for body in (b"<html>", b"[1]", b""):
        assert fetch_manifest("https://x/latest.json", lambda req, timeout=None: Resp(body)) is None
    assert fetch_manifest("not a url") is None


def test_parse_at(capsys):
    assert parse_at("") == "02:17"
    assert parse_at("3:05") == "03:05"
    assert parse_at("off") is None
    assert capsys.readouterr().err == ""
    for bad in ("25:00", "02:60", "noon", "2"):
        assert parse_at(bad) == "02:17"
        assert capsys.readouterr().err.count("\n") == 1


def test_one_failing_job_does_not_stop_the_others(capsys):
    ran = []

    def broken():
        raise RuntimeError("secret detail")

    server.run_ticks([broken, lambda: ran.append(1)])
    assert ran == [1]
    assert "secret" not in capsys.readouterr().err

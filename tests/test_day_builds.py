import http.client
import io
import json
import urllib.error

import pytest

from day.builds import BuildError, Builds

RUNS = "https://api.github.com/repos/skimap/skimap.github.io/actions/workflows/tiles.yml/runs?per_page=10"
DISPATCH = "https://api.github.com/repos/skimap/skimap.github.io/actions/workflows/tiles.yml/dispatches"


class Resp:
    def __init__(self, body=b""):
        self._body = body

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class Fake:
    """Records requests; answers the runs list with `runs`, or raises `error`."""

    def __init__(self, runs=(), error=None):
        self.runs, self.error, self.requests = list(runs), error, []

    def __call__(self, req, timeout=None):
        self.requests.append(req)
        if self.error:
            raise self.error
        if req.get_method() == "POST":
            return Resp(b"")
        return Resp(json.dumps({"workflow_runs": self.runs}).encode())


def run(status, conclusion=None, started="2026-12-11T10:00:00Z", updated="2026-12-11T10:05:00Z"):
    return {"status": status, "conclusion": conclusion, "run_started_at": started, "updated_at": updated}


@pytest.mark.parametrize("status", ["queued", "waiting", "requested", "pending"])
def test_latest_queued_states(status):
    out = Builds("t", opener=Fake([run(status)])).latest()
    assert out == {"state": "queued", "started": "2026-12-11T10:00:00Z", "finished": None}


def test_latest_maps_github_states():
    def latest(r):
        return Builds("t", opener=Fake([r] if r else [])).latest()
    assert latest(run("in_progress")) == {"state": "running", "started": "2026-12-11T10:00:00Z", "finished": None}
    assert latest(run("completed", "success")) == {
        "state": "done", "started": "2026-12-11T10:00:00Z", "finished": "2026-12-11T10:05:00Z"}
    for c in ("failure", "cancelled", None, "timed_out"):
        assert latest(run("completed", c))["state"] == "failed"
    assert latest(None) == {"state": "none", "started": None, "finished": None}


def test_latest_asks_the_tiles_workflow():
    f = Fake([run("completed", "success")])
    Builds("tok", opener=f).latest()
    (req,) = f.requests
    assert req.full_url == RUNS
    assert req.get_method() == "GET"
    assert req.get_header("Authorization") == "Bearer tok"
    assert req.get_header("Accept") == "application/vnd.github+json"
    assert req.get_header("X-github-api-version") == "2022-11-28"


def test_start_dispatches_on_main():
    f = Fake([run("completed", "success")])
    assert Builds("tok", opener=f).start() is None
    post = f.requests[-1]
    assert (post.get_method(), post.full_url) == ("POST", DISPATCH)
    assert json.loads(post.data) == {"ref": "main"}
    assert post.get_header("Authorization") == "Bearer tok"


def test_a_nightly_start_says_so():
    f = Fake([run("completed", "success")])
    Builds("tok", opener=f).start(nightly=True)
    assert json.loads(f.requests[-1].data) == {"ref": "main", "inputs": {"nightly": "true"}}


@pytest.mark.parametrize("status", ["queued", "in_progress"])
def test_start_refuses_while_a_run_is_queued_or_running(status):
    f = Fake([run(status)])
    with pytest.raises(BuildError) as e:
        Builds("t", opener=f).start()
    assert (e.value.status, e.value.code) == (409, "already_running")
    assert all(r.get_method() == "GET" for r in f.requests)


def test_no_token_is_503():
    f = Fake()
    b = Builds("", opener=f)
    for call in (b.latest, b.start):
        with pytest.raises(BuildError) as e:
            call()
        assert (e.value.status, e.value.code) == (503, "no_token")
    assert f.requests == []


@pytest.mark.parametrize("error", [
    urllib.error.HTTPError(RUNS, 401, "Bad credentials", {}, io.BytesIO(b"{}")),
    urllib.error.URLError("unreachable"),
    TimeoutError(),
    http.client.IncompleteRead(b""),
    http.client.RemoteDisconnected("closed"),
])
def test_github_errors_are_502(error):
    b = Builds("t", opener=Fake(error=error))
    for call in (b.latest, b.start):
        with pytest.raises(BuildError) as e:
            call()
        assert (e.value.status, e.value.code) == (502, "github_failed")


def test_each_github_call_has_a_5_second_timeout():
    seen = []

    def opener(req, timeout=None):
        seen.append(timeout)
        return Resp(json.dumps({"workflow_runs": []}).encode())

    Builds("t", opener=opener).start()  # two calls: the runs list, then the dispatch
    assert seen == [5, 5]


def test_garbage_answer_is_502():
    b = Builds("t", opener=lambda req, timeout=None: Resp(b"<html>"))
    with pytest.raises(BuildError) as e:
        b.latest()
    assert (e.value.status, e.value.code) == (502, "github_failed")


def test_a_failure_leaves_nothing_stuck():
    f = Fake([run("completed", "success")], error=urllib.error.URLError("down"))
    b = Builds("t", opener=f)
    with pytest.raises(BuildError):
        b.start()
    f.error = None
    assert b.latest()["state"] == "done"
    b.start()
    assert f.requests[-1].get_method() == "POST"


@pytest.mark.parametrize("status, state", [
    ("in_progress", "running"), ("queued", "queued"), ("pending", "queued"), ("waiting", "queued"),
    ("requested", "queued"), ("some_new_status", "queued")])
def test_an_older_unfinished_run_wins_over_a_newer_finished_one(status, state):
    older = run(status, started="2026-12-11T09:00:00Z")
    f = Fake([run("completed", "success"), older])
    b = Builds("t", opener=f)
    assert b.latest() == {"state": state, "started": "2026-12-11T09:00:00Z", "finished": None}
    assert len(f.requests) == 1
    with pytest.raises(BuildError) as e:
        b.start()
    assert e.value.code == "already_running"


def test_a_running_run_is_reported_before_a_waiting_one():
    f = Fake([run("pending"), run("in_progress")])
    assert Builds("t", opener=f).latest()["state"] == "running"


@pytest.mark.parametrize("runs, health", [
    ([run("completed", "success")], "ok"),
    ([run("completed", "failure"), run("completed", "success")], "failed"),
    ([run("completed", "timed_out")], "failed"),
    ([run("completed", "cancelled"), run("completed", "success")], "ok"),
    ([run("in_progress"), run("completed", "skipped"), run("completed", "failure")], "failed"),
    ([run("in_progress")], None),
    ([run("completed", "cancelled")], None),
    ([], None),
])
def test_health_is_the_newest_run_that_succeeded_or_failed(runs, health):
    f = Fake(runs)
    assert Builds("t", opener=f).health() == health
    (req,) = f.requests
    assert req.full_url == RUNS


def test_health_errors_are_build_errors():
    with pytest.raises(BuildError) as e:
        Builds("", opener=Fake()).health()
    assert e.value.code == "no_token"
    with pytest.raises(BuildError) as e:
        Builds("t", opener=lambda req, timeout=None: Resp(b"<html>")).health()
    assert e.value.code == "github_failed"

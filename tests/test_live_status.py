"""What is open at a resort: LiftRadar is asked for a file at most once an hour, for everyone together."""
import io
import json
import threading
import urllib.error

import pytest

from live.server import Store, make_server
from live.status import BASE, IP_PER_HOUR, PAUSE, STALE_MAX, TTL, Statuses, reported_at
from tests.test_live_forecast import code
from tests.test_live_server import ORIGIN, Clock, call

READ = "2026-12-28T13:41:58.824789+01:00"


def row(rid="hintertux", **over):
    return {"id": rid, "country": "at", "status": "open", "checked_at": READ, "lifts": {"open": 12, "total": 22},
            "slopes": {"open": None, "total": 32}, "details": f"json/at/{rid}.details.json",
            "source_details": {"conditions": [{"url": "https://resort.example/", "attribution_required": None},
                                              {"url": "https://free.example/", "attribution_required": False},
                                              {"url": "https://maps.example/", "attribution_required": True},
                                              {"url": "javascript:alert(1)", "attribution_required": True}]}, **over}


def details(**over):
    lift = lambda name, status: {"id": "x", "ref": None, "name": name, "type": "gondola", "status": status, "map_top_m": 2026}
    return {"fetched_at": READ, "updated_at": None,
            "lifts": [lift("8er  Sommerberg ", "open"), lift("Lärmstange", "closed"), lift("Olperer", "unknown"), lift("Kaserer", "preparation")],
            "slopes": [{"ref": "1a", "name": None, "difficulty": "easy", "status": "open"}, {"ref": None, "name": None, "status": "open"}], **over}


class Radar:
    """Stands in for LiftRadar: remembers what was asked and gives an ETag that changes with the content."""

    def __init__(self):
        self.files = {"index.json": {"resorts": [row(), row("tiny", details=None)]}, "at/hintertux.details.json": details()}
        self.asked, self.down, self.gate = [], None, None

    def __call__(self, url, etag):
        name = url.removeprefix(BASE)
        self.asked.append((name, etag))
        if self.gate:
            self.gate.wait(5)
        if self.down:
            raise self.down
        if name not in self.files:
            raise urllib.error.HTTPError(url, 404, "Not Found", {}, io.BytesIO())
        now = str(hash(json.dumps(self.files[name])))
        return None if etag == now else (json.dumps(self.files[name]).encode(), now)

    def names(self):
        out, self.asked = [n for n, _ in self.asked], []
        return out


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def radar():
    return Radar()


@pytest.fixture
def shared(clock, radar):
    return Statuses(radar, clock=clock)


HINTERTUX = {"resort": "at/hintertux"}


def test_says_what_is_open_and_when_it_was_reported(shared):
    assert shared.get(HINTERTUX, "ip") == {
        "open": "open", "at": READ, "lifts": [1, 3], "slopes": [1, 1],  # those of unknown state are not counted
        "credit": ["https://resort.example/", "https://maps.example/"],
        "l": [["8er Sommerberg", "gondola", "o"], ["Lärmstange", "gondola", "c"], ["Olperer", "gondola", "u"], ["Kaserer", "gondola", "p"]],
        "r": [["1a", "easy", "o"]]}


def test_a_resort_without_a_list_has_its_numbers(shared, radar):
    out = shared.get({"resort": "at/tiny"}, "ip")
    assert (out["lifts"], out["slopes"], out["l"], out["r"]) == ([12, 22], None, [], [])
    assert radar.names() == ["index.json"]


def test_each_file_is_asked_once_an_hour_for_everyone(shared, radar, clock):
    for i in range(5):
        shared.get(HINTERTUX, f"ip{i}")
    assert radar.names() == ["index.json", "at/hintertux.details.json"]
    clock.t += TTL
    radar.files["at/hintertux.details.json"] = details(lifts=[])
    shared.get(HINTERTUX, "ip")
    assert [etag is not None for _, etag in radar.asked] == [True, True]  # it is told what we have
    assert shared.get(HINTERTUX, "ip")["l"] == []
    assert len(radar.names()) == 2


def test_a_resort_that_is_not_on_the_list_is_never_asked_for(shared, radar):
    assert code(shared.get, {"resort": "at/made-up"}, "ip") == (404, "no_resort")
    assert radar.names() == ["index.json"]
    for bad in ({}, {"resort": "../index"}, {"resort": "at/x/y"}, {"resort": "at/hintertux\n"}):
        assert code(shared.get, bad, "ip") == (400, "bad_request")
    assert radar.names() == []


def test_the_last_report_stands_in_while_liftradar_is_down(shared, radar, clock):
    before = shared.get(HINTERTUX, "ip")
    radar.down = OSError("down")
    clock.t += TTL
    radar.names()
    assert shared.get(HINTERTUX, "ip") == before
    assert shared.get(HINTERTUX, "ip") == before
    assert radar.names() == ["index.json"]  # it is left alone, details too
    clock.t += PAUSE
    radar.down = None
    shared.get(HINTERTUX, "ip")
    assert len(radar.names()) == 2
    radar.down = OSError("down")
    clock.t += STALE_MAX + 1
    assert code(shared.get, HINTERTUX, "ip") == (503, "no_status")


def test_one_missing_or_broken_file_does_not_stop_the_others(shared, radar, clock):
    radar.files["index.json"]["resorts"].append(row("other"))
    radar.files["at/other.details.json"] = ["not", "a", "resort"]
    for rid in ("other", "hintertux"):
        shared.get({"resort": f"at/{rid}"}, "ip")
    out = shared.get({"resort": "at/other"}, "ip")
    assert (out["lifts"], out["l"], out["at"]) == ([12, 22], [], READ)
    assert radar.names() == ["index.json", "at/other.details.json", "at/hintertux.details.json"]
    del radar.files["at/other.details.json"]
    clock.t += PAUSE
    assert shared.get({"resort": "at/other"}, "ip")["l"] == []
    assert shared.get(HINTERTUX, "ip")["l"]


def test_one_address_cannot_have_everything_fetched(shared, radar):
    many = [row(f"r{i}") for i in range(IP_PER_HOUR + 1)]
    radar.files["index.json"]["resorts"] = many
    for r in many:
        radar.files[f"at/{r['id']}.details.json"] = details()
    out = [shared.get({"resort": f"at/{r['id']}"}, "ip")["l"] for r in many]
    assert all(out[:-1]) and out[-1] == []
    assert shared.get({"resort": f"at/{many[-1]['id']}"}, "other")["l"]


def test_only_so_many_resorts_are_kept(shared, radar, monkeypatch, clock):
    monkeypatch.setattr("live.status.MAX_KEPT", 2)
    radar.files["index.json"]["resorts"] = [row(f"r{i}") for i in range(4)]
    for i in range(4):
        radar.files[f"at/r{i}.details.json"] = details()
        shared.get({"resort": f"at/r{i}"}, "ip")
    assert sorted(shared.files) == ["at/r2.details.json", "at/r3.details.json", "index.json"]
    clock.t += STALE_MAX + 1
    shared.sweep()
    assert not shared.files and not shared.asked_by


def test_phones_that_ask_together_cause_one_ask(shared, radar):
    radar.gate = threading.Event()
    got = []
    threads = [threading.Thread(target=lambda: got.append(shared.get(HINTERTUX, "ip"))) for _ in range(6)]
    for t in threads:
        t.start()
    radar.gate.set()
    for t in threads:
        t.join(5)
    assert len(got) == 6 and len(radar.names()) == 2


@pytest.mark.parametrize("updated,at", [
    (None, READ), ("nonsense", READ), ("2026-12-28T11:36:55+01:00", READ), ("2026-12-29T00:10:00+01:00", READ),
    ("2026-12-27T18:00:00+01:00", "2026-12-27T18:00:00+01:00"),
    ("2026-12-27T23:30:00+00:00", READ)])  # already the 28th where the resort is
def test_a_resort_s_own_time_counts_when_it_is_of_an_earlier_day(updated, at):
    assert reported_at(READ, updated) == at


@pytest.mark.parametrize("source, at", [
    ("https://opendatahub.com/", READ), ("https://tourism.opendatahub.com/x", READ),
    ("https://resort.example/", "2026-12-18T17:20:16+01:00"), ("https://notopendatahub.com/", "2026-12-18T17:20:16+01:00"),
    (None, "2026-12-18T17:20:16+01:00"), (["x"], "2026-12-18T17:20:16+01:00"), ("https://[", "2026-12-18T17:20:16+01:00")])
def test_the_open_data_hub_gives_the_time_of_the_last_change_not_of_the_report(shared, radar, source, at):
    radar.files["at/hintertux.details.json"].update(updated_at="2026-12-18T17:20:16+01:00", source=source)
    assert shared.get(HINTERTUX, "ip")["at"] == at


INTERMAPS = "https://www.intermaps.com/"


@pytest.mark.parametrize("updated, states, at", [
    ("2026-12-27T13:26:10+01:00", ("open", "closed"), READ),
    ("2026-12-15T07:00:00+01:00", ("open", "closed"), READ),
    ("2026-12-13T07:00:00+01:00", ("open", "closed"), "2026-12-13T07:00:00+01:00"),  # a list that nobody looks after
    ("2026-12-27T13:26:10+01:00", ("closed", "closed"), "2026-12-27T13:26:10+01:00"),
    ("nonsense", ("open", "closed"), READ), (None, ("open", "closed"), READ)])
def test_a_list_of_intermaps_stands_until_the_resort_changes_it(shared, radar, updated, states, at):
    lifts = [{"name": f"Lift {i}", "type": "chairlift", "status": s} for i, s in enumerate(states)]
    radar.files["at/hintertux.details.json"].update(updated_at=updated, source=INTERMAPS, lifts=lifts)
    assert shared.get(HINTERTUX, "ip")["at"] == at


def test_the_address_of_the_server(radar):
    srv = make_server(0, [ORIGIN], Store(), statuses=Statuses(radar))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        base = f"http://127.0.0.1:{srv.server_address[1]}"
        status, raw, h = call(base + "/status?resort=at/hintertux", headers={"Origin": ORIGIN})
        assert (status, json.loads(raw)["open"], h["Access-Control-Allow-Origin"]) == (200, "open", ORIGIN)
        assert call(base + "/status?resort=at/hintertux&resort=x")[0] == 400
        assert call(base + "/status?resort=at/none")[0] == 404
    finally:
        srv.shutdown()
        srv.server_close()

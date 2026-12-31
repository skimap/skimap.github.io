"""The shared weather forecast: one ask an hour per ski area for everyone, within the weather service's limits."""
import http.client
import json
import threading
import urllib.parse

import pytest

from live import weather_check
from live.forecast import AREA_TTL, COLUMNS, IP_PER_HOUR, LATE_MAX, OWN_PAUSE, OWN_TIMEOUT, PAUSE, PER_DAY, PER_HOUR, PER_MINUTE, STALE_MAX, TIMEOUT, WARM, Forecasts
from live.server import LiveError, Store, make_server
from tests.test_live_server import ORIGIN, Clock, call

KAPRUN = {"lat": "47.2000", "lon": "12.7000", "elev": "1800"}


def answer(hours=168, **over):
    cols = {k: [1] * hours for k in COLUMNS[1:]}
    return json.dumps({"latitude": 47.2, "hourly": {"time": ["2026-01-15T00:00"] * hours, "is_day": [0] * hours, **cols, **over}}).encode()


class Service:
    """Stands in for the weather service: remembers what was asked, answers or fails as told."""

    def __init__(self):
        self.urls, self.reply, self.gate = [], answer(), None

    def __call__(self, url, timeout=None):
        self.urls.append(url)
        if self.gate:
            self.gate.wait(5)
        if isinstance(self.reply, Exception):
            raise self.reply
        return self.reply


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def service():
    return Service()


@pytest.fixture
def shared(clock, service):
    return Forecasts(service, clock=clock)


def code(fn, *args):
    with pytest.raises(LiveError) as e:
        fn(*args)
    return e.value.status, e.value.code


def test_asks_what_the_app_asked_and_keeps_only_what_it_reads(shared, service):
    out = shared.get(KAPRUN, "ip")
    u = urllib.parse.urlsplit(service.urls[0])
    assert (u.scheme, u.netloc, u.path) == ("https", "api.open-meteo.com", "/v1/forecast")
    assert dict(urllib.parse.parse_qsl(u.query)) == {
        "latitude": "47.2000", "longitude": "12.7000", "elevation": "1800", "timezone": "auto",
        "hourly": "temperature_2m,cloud_cover_low,cloud_cover_mid,snowfall,rain,showers", "past_days": "1", "forecast_days": "6"}
    assert out["age"] == 0
    assert set(out["hourly"]) == {"time", "temperature_2m", "cloud_cover_low", "cloud_cover_mid", "snowfall", "rain", "showers"}


def test_everyone_shares_one_ask_for_an_hour(shared, service, clock):
    shared.get(KAPRUN, "a")
    clock.t += AREA_TTL - 1
    assert shared.get(KAPRUN, "b")["age"] == AREA_TTL - 1
    assert len(service.urls) == 1
    clock.t += 1
    assert shared.get(KAPRUN, "c")["age"] == 0
    assert len(service.urls) == 2


def test_another_area_is_asked_on_its_own(shared, service):
    shared.get(KAPRUN, "a")
    shared.get({**KAPRUN, "lat": "46.1000"}, "a")
    assert len(service.urls) == 2


def test_many_at_once_ask_once(shared, service):
    service.gate = threading.Event()
    got = []
    ts = [threading.Thread(target=lambda: got.append(shared.get(KAPRUN, "ip"))) for _ in range(8)]
    for t in ts:
        t.start()
    service.gate.set()
    for t in ts:
        t.join(5)
    assert len(got) == 8 and len(service.urls) == 1


@pytest.mark.parametrize("reply", [OSError("down"), http.client.IncompleteRead(b""), b"not json", b"[]", b'{"hourly": {}}', answer(snowfall=[1]), answer(hours=0),
                                   answer(time="x")])
def test_an_older_one_stands_in_when_the_service_fails(shared, service, clock, reply):
    shared.get(KAPRUN, "ip")
    service.reply = reply
    clock.t += AREA_TTL + PAUSE
    assert shared.get(KAPRUN, "ip")["age"] == AREA_TTL + PAUSE
    clock.t += STALE_MAX
    assert code(shared.get, KAPRUN, "ip") == (503, "no_forecast")


def test_after_a_failure_the_service_is_left_alone_for_a_while(shared, service, clock):
    service.reply = OSError("429")
    assert code(shared.get, KAPRUN, "ip") == (503, "no_forecast")
    assert code(shared.get, {**KAPRUN, "lat": "46.0000"}, "ip") == (503, "no_forecast")
    assert len(service.urls) == 1
    service.reply = answer()
    clock.t += PAUSE
    assert shared.get(KAPRUN, "ip")["age"] == 0


@pytest.mark.parametrize("limit,window", [(PER_MINUTE, 60), (PER_HOUR, 3600), (PER_DAY, 86400)])
def test_stays_under_the_services_limits(service, clock, limit, window):
    shared = Forecasts(service, clock=clock)
    step = (window - 1) / limit
    for i in range(limit):
        shared.get({**KAPRUN, "lat": f"{40 + i / 1000:.4f}"}, f"ip{i}")
        clock.t += step
    assert len(service.urls) == limit
    assert code(shared.get, {**KAPRUN, "lat": "60.0000"}, "new") == (503, "no_forecast")
    assert len(service.urls) == limit
    clock.t += step + 1
    shared.get({**KAPRUN, "lat": "60.0000"}, "new")


def test_one_address_cannot_use_up_the_day(shared, service, clock):
    for i in range(IP_PER_HOUR):
        shared.get({**KAPRUN, "lat": f"{40 + i / 100:.4f}"}, "greedy")
    assert code(shared.get, KAPRUN, "greedy") == (503, "no_forecast")
    shared.get(KAPRUN, "other")
    assert shared.get(KAPRUN, "greedy")["age"] == 0  # what is there already stays free
    clock.t += 3600
    shared.get({**KAPRUN, "lat": "60.0000"}, "greedy")


@pytest.mark.parametrize("query", [{}, {"lat": "47.2", "lon": "12.7"}, {**KAPRUN, "lat": "nan"}, {**KAPRUN, "lat": "91"}, {**KAPRUN, "lon": "x"},
                                   {**KAPRUN, "lon": "-181"}, {**KAPRUN, "elev": "9000"}, {**KAPRUN, "elev": "inf"}])
def test_only_real_places(shared, service, query):
    assert code(shared.get, query, "ip") == (400, "bad_request")
    assert service.urls == []


def test_same_place_written_otherwise_is_the_same_area(shared, service):
    shared.get(KAPRUN, "ip")
    shared.get({"lat": "47.20001", "lon": "12.7", "elev": "1800.2"}, "ip")
    assert len(service.urls) == 1


def test_sweep_forgets_old_forecasts_and_addresses(shared, clock):
    shared.get(KAPRUN, "ip")
    clock.t += STALE_MAX + 1
    shared.sweep()
    assert not shared.areas and not shared.asked_by


def test_http(service):
    srv = make_server(0, [ORIGIN], Store(), forecasts=Forecasts(service))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/forecast"
    try:
        status, raw, h = call(base + "?" + urllib.parse.urlencode(KAPRUN), headers={"Origin": ORIGIN})
        assert status == 200 and json.loads(raw)["age"] == 0
        assert h["Access-Control-Allow-Origin"] == ORIGIN
        assert call(base)[0] == 400
        assert call(base + "?lat=1&lat=2&lon=3&elev=4")[0] == 400
        assert call(base, "POST", {})[0] == 404
    finally:
        srv.shutdown()
        srv.server_close()


def test_the_oldest_areas_make_room(shared, service, clock, monkeypatch):
    monkeypatch.setattr("live.forecast.MAX_AREAS", 3)
    for lat in (47, 48, 49, 47.5):
        shared.get({"lat": str(lat), "lon": "12", "elev": "1000"}, f"ip{lat}")
        clock.t += 1
    assert [p[0] for p in shared.areas] == ["48.0000", "49.0000", "47.5000"]


OWN = "http://127.0.0.1:8789"


class Both:
    """Our own copy and the free service, each answering or failing as told. Our own copy is asked for each value by
    itself, side by side; that counts as one ask."""

    def __init__(self):
        self.own, self.free, self.asked, self.waiting, self.urls = answer(), answer(), [], [], []

    def background(self):
        while self.waiting:
            self.waiting.pop(0)()

    def __call__(self, url, timeout):
        name = "own" if url.startswith(OWN + "/v1/forecast?") else "free"
        self.urls.append(url)
        if name == "free" or "hourly=temperature_2m&" in url:
            self.asked.append((name, timeout))
        reply = getattr(self, name)
        if isinstance(reply, Exception):
            raise reply
        return reply

    def names(self):
        out, self.asked = [n for n, _ in self.asked], []
        return out


@pytest.fixture
def both():
    return Both()


@pytest.fixture
def mine(both, clock):
    return Forecasts(both, clock=clock, own=OWN + "/", later=both.waiting.append)


def test_our_own_copy_is_asked_first_and_the_phone_is_told(mine, both):
    got = mine.get(KAPRUN, "ip")
    assert got["own"] is True and got["source"] == "own"
    assert both.asked == [("own", OWN_TIMEOUT)]


def test_our_own_copy_is_asked_for_the_values_side_by_side(both, clock):
    together = threading.Barrier(len(COLUMNS) - 1, timeout=5)

    def fetch(url, timeout):
        together.wait()  # breaks unless all of them are on their way at once
        return both(url, timeout)

    got = Forecasts(fetch, clock=clock, own=OWN).get(KAPRUN, "ip")
    assert got["source"] == "own" and set(got["hourly"]) == set(COLUMNS)


def test_values_of_different_hours_are_not_put_together(mine, both, clock):
    def fetch(url, timeout):  # midnight passed between two of the questions
        return answer(time=["2026-01-16T00:00"] * 168) if "hourly=rain&" in url else both(url, timeout)

    mine.fetch, mine.free = fetch, False
    assert code(mine.get, KAPRUN, "ip") == (503, "no_forecast")


def test_after_an_hour_the_last_one_is_shown_while_a_new_one_is_fetched(mine, both, clock):
    mine.get(KAPRUN, "ip")
    clock.t += AREA_TTL
    assert [mine.get(KAPRUN, "ip")["age"] for _ in range(3)] == [AREA_TTL] * 3
    assert both.names() == ["own"] and len(both.waiting) == 1  # nobody waited, and one of them asks
    both.background()
    assert both.names() == ["own"]
    assert mine.get(KAPRUN, "ip")["age"] == 0 and both.names() == []


def test_one_that_is_too_old_is_not_shown_at_once(mine, both, clock):
    mine.get(KAPRUN, "ip")
    clock.t += LATE_MAX + 1
    assert mine.get(KAPRUN, "ip")["age"] == 0


def test_without_our_own_copy_the_answer_is_as_before(shared):
    assert set(shared.get(KAPRUN, "ip")) == {"age", "hourly"} and shared.health() == ""


def test_the_last_forecast_comes_before_the_free_service(mine, both, clock):
    mine.get(KAPRUN, "ip")
    both.own = OSError("down")
    clock.t += LATE_MAX + 1
    assert mine.get(KAPRUN, "ip")["age"] == LATE_MAX + 1
    assert both.asked[1:] == [("own", TIMEOUT)]  # nobody waits long when there is something to show
    both.names()
    assert mine.get(KAPRUN, "ip")["age"] == LATE_MAX + 1 and both.names() == []  # it rests
    clock.t += STALE_MAX
    assert mine.get(KAPRUN, "ip")["age"] == 0 and both.names() == ["own", "free"]


def test_the_answer_says_who_made_the_forecast_also_when_it_is_remembered(mine, both, clock):
    both.own = OSError("down")
    assert mine.get(KAPRUN, "ip")["source"] == "free"
    assert mine.get(KAPRUN, "ip")["source"] == "free"  # remembered: still the free service's
    both.own = answer()
    clock.t += OWN_PAUSE
    assert mine.get(KAPRUN, "ip")["source"] == "own"
    both.own = OSError("down")
    clock.t += AREA_TTL
    assert (mine.get(KAPRUN, "ip")["source"], mine.get(KAPRUN, "ip")["age"]) == ("own", AREA_TTL)


def test_a_new_area_comes_from_the_free_service_while_our_copy_is_down(mine, both, clock):
    both.own = OSError("down")
    assert mine.get(KAPRUN, "ip")["age"] == 0 and both.names() == ["own", "free"]
    mine.get({**KAPRUN, "lat": "46"}, "ip")
    assert both.names() == ["free"]
    both.own = answer()
    clock.t += OWN_PAUSE
    mine.get({**KAPRUN, "lat": "45"}, "ip")
    assert both.names() == ["own"] and mine.health() == "weather ok"


def test_what_the_free_service_gave_is_replaced_as_soon_as_our_copy_is_back(mine, both, clock):
    both.own = OSError("down")
    mine.get(KAPRUN, "ip")
    both.names()
    assert mine.get(KAPRUN, "ip")["source"] == "free" and both.names() == []  # our copy rests
    clock.t += OWN_PAUSE
    assert mine.get(KAPRUN, "ip")["source"] == "free" and both.names() == ["own"]  # still down: not asked of the free one again
    both.own = answer()
    clock.t += OWN_PAUSE
    assert mine.get(KAPRUN, "ip") | {"hourly": 0} == {"age": 0, "own": True, "source": "own", "hourly": 0}


def test_a_slow_refresh_does_not_send_other_areas_to_the_free_service(mine, both, clock):
    mine.get(KAPRUN, "ip")
    clock.t += LATE_MAX + 1
    both.own = TimeoutError()
    assert mine.get(KAPRUN, "ip")["age"] == LATE_MAX + 1 and mine.health() == "weather ok"
    both.own = answer()
    both.names()
    assert mine.get({**KAPRUN, "lat": "46"}, "ip")["source"] == "own" and both.names() == ["own"]


def test_a_copy_that_does_not_answer_in_the_long_time_rests(mine, both):
    both.own = TimeoutError()
    assert mine.get(KAPRUN, "ip")["source"] == "free" and mine.health() == "weather down"
    both.names()
    mine.get({**KAPRUN, "lat": "46"}, "ip")
    assert both.names() == ["free"]


def test_the_free_service_is_never_asked_when_switched_off(both, clock):
    alone = Forecasts(both, clock=clock, own=OWN, free=False)
    both.own = OSError("down")
    assert code(alone.get, KAPRUN, "ip") == (503, "no_forecast")
    assert code(alone.get, KAPRUN, "ip") == (503, "no_forecast")
    assert both.names() == ["own"]


def test_the_free_limits_do_not_hold_back_our_own_copy(mine, both, monkeypatch):
    monkeypatch.setattr("live.forecast.PER_MINUTE", 1)
    for i in range(5):
        mine.get({**KAPRUN, "lat": f"4{i}"}, f"ip{i}")
    both.own = OSError("down")
    mine.get({**KAPRUN, "lat": "50"}, "a")
    assert code(mine.get, {**KAPRUN, "lat": "51"}, "b") == (503, "no_forecast")
    assert both.names() == ["own"] * 6 + ["free"]


def test_warming_up_says_whether_the_weather_works(mine, both, clock):
    assert mine.health() == "weather starting"
    assert mine.warm() and mine.health() == "weather ok" and both.names() == ["own"] * len(WARM)
    both.own = answer(cloud_cover_low=[1] * 95 + [None])
    assert not mine.warm() and mine.health() == "weather down"
    both.own = OSError("down")
    both.names()
    assert not mine.warm() and mine.health() == "weather down" and both.names() == ["own"]


def test_health_tells_about_the_weather(both):
    srv = make_server(0, [ORIGIN], Store(), forecasts=Forecasts(both, own=OWN))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        assert call(f"http://127.0.0.1:{srv.server_address[1]}/health")[1] == b"ok weather starting"
    finally:
        srv.shutdown()
        srv.server_close()


@pytest.mark.parametrize("free,agrees", [(answer(), True), (answer(snowfall=[1] * 150 + [2] * 18), True),
                                         (answer(snowfall=[2] * 168), False), (OSError("refused"), False)])
def test_the_comparison_on_the_vm(both, free, agrees):
    both.free, lines = free, []
    assert weather_check.check(OWN, both, lines.append) is agrees
    assert len(lines) == len(weather_check.PLACES) + 1

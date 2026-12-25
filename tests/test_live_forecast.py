"""The shared weather forecast: one ask an hour per ski area for everyone, within the weather service's limits."""
import http.client
import json
import threading
import urllib.parse

import pytest

from live.forecast import AREA_TTL, IP_PER_HOUR, PAUSE, PER_DAY, PER_HOUR, PER_MINUTE, STALE_MAX, Forecasts
from live.server import LiveError, Store, make_server
from tests.test_live_server import ORIGIN, Clock, call

KAPRUN = {"lat": "47.2000", "lon": "12.7000", "elev": "1800"}


def answer(hours=96, **over):
    cols = {k: [1] * hours for k in ("temperature_2m", "cloud_cover_low", "cloud_cover_mid", "snowfall")}
    return json.dumps({"latitude": 47.2, "hourly": {"time": ["2026-01-15T00:00"] * hours, "is_day": [0] * hours, **cols, **over}}).encode()


class Service:
    """Stands in for the weather service: remembers what was asked, answers or fails as told."""

    def __init__(self):
        self.urls, self.reply, self.gate = [], answer(), None

    def __call__(self, url):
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
        "hourly": "temperature_2m,cloud_cover_low,cloud_cover_mid,snowfall", "past_days": "1", "forecast_days": "3"}
    assert out["age"] == 0
    assert set(out["hourly"]) == {"time", "temperature_2m", "cloud_cover_low", "cloud_cover_mid", "snowfall"}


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

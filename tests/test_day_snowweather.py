"""The weather behind the snow prediction: our own copy, asked seldom and never for long."""
import io
import json
import threading
from datetime import date, timedelta
from urllib.parse import parse_qs, urlsplit

import pytest

from day.snowweather import AHEAD, AT_ONCE, DAY_PARTS, FAILED_S, KEEP_S, LATE_S, PLACES, VARIABLES, SnowWeather, read_weather


def answer(hours=3, **more):
    hourly = {"time": [f"2026-01-16T{h:02d}:00" for h in range(hours)], **{v: [1.0] * hours for v in VARIABLES}}
    return {"elevation": 2275.0, "hourly": hourly, **more}


def asked_for(url, shift=0):
    """The answer of a good weather copy: the asked value for every hour of the asked days, as day * 100 + hour."""
    q = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
    day, last = (date.fromisoformat(q[k]) + timedelta(shift) for k in ("start_date", "end_date"))
    times, values = [], []
    while day <= last:
        times += [f"{day}T{h:02d}:00" for h in range(24)]
        values += [day.day * 100.0 + h for h in range(24)]
        day += timedelta(1)
    return {"elevation": 2275.0, "hourly": {"time": times, q["hourly"]: values}}


class Copy:
    """Stands in for our weather copy. `body`: what it says instead of a good answer; None: it is down."""
    GOOD = object()

    def __init__(self):
        self.urls, self.now, self.body, self.waiting = [], 1768564800.0, self.GOOD, []  # noon on 16 January 2026
        self.weather = SnowWeather("http://127.0.0.1:1/", self.open, lambda: self.now, self.waiting.append)

    def open(self, url, timeout):
        assert timeout <= 35  # the app waits 40
        self.urls.append(url)
        if self.body is None:
            raise OSError
        return io.BytesIO(json.dumps(asked_for(url) if self.body is self.GOOD else self.body).encode())

    def questions(self):
        """How often the weather of a place was asked for: the temperature of the first days goes first."""
        return sum("hourly=temperature_2m&" in url for url in self.urls if "start_date=2026-01-10" in url)

    def background(self):
        while self.waiting:
            self.waiting.pop(0)()


def test_one_question_an_hour_for_a_place():
    c = Copy()
    got = c.weather.at(47.20012, 12.69988)
    assert (got.elev, got.start) == (2275.0, 1768003200)  # 10 January: six days back
    assert set(got.hours) == set(VARIABLES)
    assert all(hours == [d * 100 + h for d in range(10, 20) for h in range(24)] for hours in got.hours.values())
    assert c.weather.at(47.2, 12.7) is got and c.questions() == 1
    assert "http://127.0.0.1:1/v1/forecast?latitude=47.2&longitude=12.7&hourly=rain&start_date=2026-01-10&end_date=2026-01-12&timezone=GMT" in c.urls
    assert not any("elevation" in url for url in c.urls)
    c.weather.at(47.21, 12.7)
    assert c.questions() == 2


def test_the_values_and_parts_of_the_days_are_asked_for_side_by_side():
    c, together = Copy(), threading.Barrier(len(VARIABLES) * DAY_PARTS, timeout=5)
    alone = c.open

    def open_(url, timeout):
        together.wait()  # breaks unless all of them are on their way at once
        return alone(url, timeout)

    c.weather._open = open_
    assert c.weather.at(47.2, 12.7) is not None


def test_after_an_hour_the_last_one_is_shown_while_a_new_one_is_fetched():
    c = Copy()
    first = c.weather.at(47.2, 12.7)
    c.now += KEEP_S
    assert c.weather.at(47.2, 12.7) is first and c.weather.at(47.2, 12.7) is first
    assert len(c.waiting) == 1 and c.questions() == 1  # nobody waited, and one of them asks
    c.background()
    second = c.weather.at(47.2, 12.7)
    assert second is not first and c.questions() == 2 and not c.waiting


def test_one_that_is_too_old_is_not_shown():
    c = Copy()
    first = c.weather.at(47.2, 12.7)
    c.now += LATE_S
    assert c.weather.at(47.2, 12.7) is not first and c.questions() == 2


def test_the_last_one_stands_in_while_the_weather_server_is_down(capsys):
    c = Copy()
    first = c.weather.at(47.2, 12.7)
    c.body, c.now = None, c.now + KEEP_S
    assert c.weather.at(47.2, 12.7) is first
    c.background()
    assert c.weather.at(47.2, 12.7) is first and not c.waiting  # it rests a minute
    c.now += FAILED_S
    assert c.weather.at(47.2, 12.7) is first and len(c.waiting) == 1


@pytest.mark.parametrize("bad", [None, {}, {"error": True}, answer(elevation=None), answer(hourly={"time": []}), []])
def test_a_failure_is_no_weather_and_rests_a_minute(bad, capsys):
    c = Copy()
    c.body, good = bad, c.body
    assert c.weather.at(47.2, 12.7) is None and c.weather.at(47.2, 12.7) is None
    assert c.questions() == 1
    assert "47.2" not in capsys.readouterr().err
    c.body, c.now = good, c.now + FAILED_S
    assert c.weather.at(47.2, 12.7) is not None


def test_other_hours_than_those_asked_for_are_not_put_together(capsys):
    c = Copy()
    c.weather._open = lambda url, timeout: io.BytesIO(json.dumps(asked_for(url, shift="=rain&" in url)).encode())
    assert c.weather.at(47.2, 12.7) is None


def test_an_area_is_loaded_ahead_once_an_hour():
    c = Copy()
    c.weather.ahead(47.2349, 12.6712)
    c.weather.ahead(47.1801, 12.7499)
    assert c.questions() == 0 and len(c.waiting) == 1  # nobody waits for it
    c.background()
    assert c.questions() == 1 and "latitude=47.2&longitude=12.7&" in c.urls[0]
    c.weather.ahead(47.2, 12.7)
    assert not c.waiting
    c.now += KEEP_S
    c.weather.ahead(47.2, 12.7)
    assert len(c.waiting) == 1


def test_loading_ahead_leaves_room_for_the_slopes_that_were_tapped():
    c = Copy()
    for i in range(9):
        c.weather.ahead(40 + i, 10)
    assert len(c.waiting) == AHEAD < AT_ONCE
    assert c.weather.at(47.2, 12.7) is not None


def test_nothing_is_loaded_ahead_while_the_weather_server_is_down(capsys):
    c = Copy()
    c.body = None
    assert c.weather.at(47.2, 12.7) is None
    c.weather.ahead(46, 10)
    assert not c.waiting


def test_the_memory_is_bounded():
    c = Copy()
    for i in range(PLACES + 5):
        c.weather.at(40 + i / 100, 10)
    assert len(c.weather._kept) == PLACES


def test_missing_hours():
    with pytest.raises(ValueError):
        read_weather({**answer(), "hourly": {**answer()["hourly"], "rain": [1.0]}})

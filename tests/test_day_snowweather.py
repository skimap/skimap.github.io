"""The weather behind the snow prediction: our own copy, asked seldom and never for long."""
import io
import json

import pytest

from day.snowweather import FAILED_S, KEEP_S, PLACES, VARIABLES, SnowWeather, read_weather


def answer(hours=3, **more):
    hourly = {"time": [f"2026-01-16T{h:02d}:00" for h in range(hours)], **{v: [1.0] * hours for v in VARIABLES}}
    return {"elevation": 2275.0, "hourly": hourly, **more}


class Copy:
    """Stands in for our weather copy."""

    def __init__(self):
        self.urls, self.now, self.body = [], 1000.0, answer()
        self.weather = SnowWeather("http://127.0.0.1:1/", self.open, lambda: self.now)

    def open(self, url, timeout):
        assert timeout <= 35  # the app waits 40
        self.urls.append(url)
        if self.body is None:
            raise OSError
        return io.BytesIO(json.dumps(self.body).encode())


def test_one_question_an_hour_for_a_place():
    c = Copy()
    got = c.weather.at(47.20012, 12.69988)
    assert (got.elev, got.start, len(got.hours["rain"])) == (2275.0, 1768521600, 3)
    assert c.weather.at(47.2, 12.7) is got and len(c.urls) == 1
    assert c.urls[0].startswith("http://127.0.0.1:1/v1/forecast?latitude=47.2&longitude=12.7&hourly=temperature_2m,")
    assert "elevation" not in c.urls[0] and c.urls[0].endswith("&past_days=6&forecast_days=4&timezone=GMT")
    c.weather.at(47.21, 12.7)
    c.now += KEEP_S
    c.weather.at(47.2, 12.7)
    assert len(c.urls) == 3


@pytest.mark.parametrize("bad", [None, {}, {"error": True}, answer(elevation=None), answer(hourly={"time": []}), []])
def test_a_failure_is_no_weather_and_rests_a_minute(bad, capsys):
    c = Copy()
    c.body, good = bad, c.body
    assert c.weather.at(47.2, 12.7) is None and c.weather.at(47.2, 12.7) is None
    assert len(c.urls) == 1
    assert "47.2" not in capsys.readouterr().err
    c.body, c.now = good, c.now + FAILED_S
    assert c.weather.at(47.2, 12.7) is not None


def test_the_memory_is_bounded():
    c = Copy()
    for i in range(PLACES + 5):
        c.weather.at(40 + i / 100, 10)
    assert len(c.weather._kept) == PLACES


def test_missing_hours():
    with pytest.raises(ValueError):
        read_weather({**answer(), "hourly": {**answer()["hourly"], "rain": [1.0]}})

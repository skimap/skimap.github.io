"""What skiers say about the snow: kept without a person, shown on the card, learned from at night."""
import json

import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from day import snow
from day.snow import NEW_ANSWERS, SNOW_PER_IP, SnowNight, has_season, make_weather
from day.snowmodel import LAYOUT, NAMES
from day.store import DayStore, StoreError
from tests.test_day_server import ec_k, env, rsa_k, signed_in  # noqa: F401 (fixtures)
from tests.test_day_snowmodel import NOON, weather

IP = "1.1.1.1"
FLAT = [0.0] * len(NAMES)  # the start model says perfect or hard for this; the tests ask it
PLACE = {"lat": 47.2, "lon": 13.0, "run": "run1", "aspect": 0, "slope": 30}


class Clock:
    now = NOON + 90

    def __call__(self):
        return self.now


@pytest.fixture
def store(tmp_path):
    s = DayStore(str(tmp_path / "data"), b"s" * 32, {"owner1"}, clock=Clock(), resorts=[("Kaprun", 47.2, 13.0)])
    yield s
    s.close()


def say(store, point, phone="p", ago=0, elev=2000, x=FLAT, shown=None, by="model", ip=IP, **place):
    shown = card(store)["point"] if shown is None else shown
    where, answer = store.check_snow({**PLACE, **place, "shown": shown, "by": by, "point": point, "ago": ago,
                                      "phone": phone.ljust(20, "0")}, ip)
    store.add_snow(where, answer, elev, x, ip)


def card(store, elev=2000, **place):
    return store.snow_card({**PLACE, **place}, elev, FLAT)


def refused(fn, *a, **kw):
    with pytest.raises(StoreError) as e:
        fn(*a, **kw)
    return e.value.status, e.value.code


def test_two_who_agree_change_the_headline_and_one_does_not(store):
    ours = card(store)["point"]
    assert card(store) == {"point": ours, "elev": 2000, "version": 0, "people": None, "last": None}
    say(store, 4, "a", ago=600)
    assert card(store)["people"] is None and card(store)["last"] == {"point": 4, "at": NOON - 540}
    say(store, 4, "b")
    assert card(store)["people"] == {"point": 4, "n": 2, "at": NOON + 60}
    assert card(store)["point"] == ours
    for phone in "cde":  # more say that we were right
        say(store, ours, phone)
    assert card(store)["people"] is None


def test_which_answers_count_on_the_card(store):
    say(store, 4, "a")
    say(store, 4, "b")
    assert card(store, elev=2300)["people"] and not card(store, elev=2301)["last"]
    assert not card(store, run="run2")["last"]
    store._clock.now += 3 * 3600
    assert card(store)["last"] is None


def test_a_phone_changes_its_answer_and_is_forgotten_after_a_day(store):
    say(store, 4, "a")
    say(store, 0, "a")
    assert [r[0] for r in store._db.execute("select point from snow_answers")] == [0]
    store._clock.now += 4 * 3600  # another time of day: a new answer
    say(store, 1, "a")
    say(store, 1, "a", run="run2")
    (phones,) = store._db.execute("select count(distinct phone) from snow_answers").fetchone()
    assert phones == 2  # one phone on two slopes does not show as one phone
    store.sweep()
    assert store._db.execute("select count(*) from snow_answers where phone is not null").fetchone()[0] == 3
    store._clock.now += 86400 + 60
    store.sweep()
    assert store._db.execute("select count(*) from snow_answers where phone is not null").fetchone()[0] == 0


def test_what_is_kept(store):
    say(store, 0, "secretphone", ago=3600)
    row = dict(zip([c[1] for c in store._db.execute("pragma table_info(snow_answers)")],
                   store._db.execute("select * from snow_answers").fetchone()))
    assert (row["at"], row["day"], row["resort"], row["elev"], row["layout"]) == (NOON - 3600 + 60, "2026-01-16", "Kaprun", 2000, LAYOUT)
    assert "secret" not in json.dumps(row) and IP not in json.dumps(row)


@pytest.mark.parametrize("bad, code", [
    ({"point": 5}, "bad_point"), ({"point": True}, "bad_point"), ({"point": 1.0}, "bad_point"), ({"by": "me"}, "bad_request"),
    ({"ago": -1}, "bad_request"), ({"ago": 1.5}, "bad_request"), ({"lat": 91}, "bad_place"), ({"lat": "47"}, "bad_place"),
    ({"run": "a b"}, "bad_place"), ({"run": None}, "bad_place"), ({"aspect": -3}, "bad_place"), ({"slope": 1e9}, "bad_place"),
    ({"phone": "short"}, "bad_request"), ({"phone": None}, "bad_request")])
def test_wrong_answers(store, bad, code):
    body = {**PLACE, "shown": 1, "by": "model", "point": 0, "phone": "p" * 20, **bad}
    assert refused(store.check_snow, body, IP) == (400, code)


def test_too_old_and_too_many(store):
    assert refused(say, store, 0, ago=48 * 3600 + 1) == (410, "too_old")
    for i in range(SNOW_PER_IP):
        say(store, 0, f"p{i}")
    assert refused(say, store, 0) == (429, "snow_limit")
    say(store, 0, ip="2.2.2.2")


def fogs(store, n, point, day0=0):
    """`n` days of fog before, each with one answer."""
    x = [1.0 if name == "fog" else 0.0 for name in NAMES]
    for i in range(n):
        store._clock.now = NOON + (day0 + i) * 86400
        say(store, point, x=x, ip=f"3.3.{day0}.{i}")


def test_a_better_model_takes_over_and_a_worse_one_does_not(store):
    assert store.learn_snow() is None
    fogs(store, NEW_ANSWERS, 0)
    assert store.learn_snow() == "trained" and store.snow_model()["version"] == 0
    assert store.learn_snow() == "waits"
    assert store.snow_view()["next"] == {"seen": 0, "of": NEW_ANSWERS}
    fogs(store, NEW_ANSWERS, 0, day0=30)
    assert store.learn_snow() == "used"
    model = store.snow_model()
    assert model["version"] == 1 and model["w"][NAMES.index("fog")] < -0.5
    assert store.snow_view()["resorts"][0]["name"] == "Kaprun"
    fogs(store, NEW_ANSWERS, 4, day0=60)  # the next candidate learned fog is icy, and now it is not
    assert store.learn_snow() == "dropped" and store.snow_model()["version"] == 1


def test_the_model_in_use_survives_a_restart(store, tmp_path):
    fogs(store, NEW_ANSWERS, 0)
    store.learn_snow()
    fogs(store, NEW_ANSWERS, 0, day0=30)
    store.learn_snow()
    again = DayStore(str(tmp_path / "data"), b"s" * 32, set())
    assert again.snow_model() == store.snow_model()
    again.close()


def test_answers_of_another_layout_are_left_out(store, monkeypatch):
    fogs(store, NEW_ANSWERS, 0)
    monkeypatch.setattr(snow, "LAYOUT", LAYOUT + 1)
    assert store.learn_snow() is None and store.snow_model()["version"] == 0


def test_once_a_night(store):
    clock, steps = Clock(), []
    clock.now = NOON - NOON % 86400 + 1800  # half past midnight
    store.learn_snow = lambda: steps.append(1)
    night = SnowNight(store, clock)
    for later, want in ((0, 0), (3600, 1), (3600, 1), (22 * 3600, 1), (3600, 2)):
        clock.now += later
        night.tick()
        assert len(steps) == want


def test_the_owners_view(store):
    empty = store.snow_view()
    assert (empty["answers"], empty["right"], empty["weeks"], empty["next"]) == (0, {"yes": 0, "of": 0}, [], None)
    assert empty["missed"] == {"one": 0, "more": 0, "most": None} and empty["version"] == {"id": 0, "made": None, "answers": 0}
    assert ("fog", 0) in empty["learned"] and ("refrozen", -1) in empty["learned"]
    for phone, point in zip("abcde", (1, 1, 2, 2, 4)):
        say(store, point, phone, shown=1)
    say(store, 0, "f", shown=4, by="people")  # says nothing about the model
    store._clock.now += 7 * 86400
    say(store, 1, "a", shown=1)
    view = store.snow_view()
    assert (view["answers"], view["days"], view["right"]) == (7, 2, {"yes": 3, "of": 6})
    assert view["weeks"] == [{"week": "2026-01-12", "yes": 2, "of": 5}, {"week": "2026-01-19", "yes": 1, "of": 1}]
    assert view["missed"] == {"one": 2, "more": 1, "most": [1, 2]}


class Sky:
    """Our weather copy, with one kind of weather everywhere."""
    asked, up = [], True

    def at(self, lat, lon):
        self.asked.append((lat, lon))
        return weather(elev=2275) if self.up else None

    def ahead(self, lat, lon):
        self.asked.append((lat, lon, "ahead"))


def test_the_area_on_the_map_is_loaded_ahead(env):  # noqa: F811
    api, _, server = env
    path = "/day/snow/ahead?lat=47.2&lon=12.7"
    assert api.call("GET", path)[0] == 204  # a server without a weather copy
    sky = server.snow_weather = Sky()
    sky.asked, server.clock = [], Clock()
    assert api.call("GET", path)[0] == 204 and sky.asked == [(47.2, 12.7, "ahead")]
    for bad in ("/day/snow/ahead", "/day/snow/ahead?lat=x&lon=1", "/day/snow/ahead?lat=nan&lon=1", "/day/snow/ahead?lat=91&lon=1"):
        assert api.call("GET", bad)[:2] == (400, {"error": "bad_place"})
    server.clock = lambda: NOON + 180 * 86400  # no snow in summer
    assert api.call("GET", path)[0] == 204 and len(sky.asked) == 1


def test_over_http(env, ec_k):  # noqa: F811
    api, store, server = env
    path = "/day/snow?lat=47.2&lon=13&run=run1&aspect=180&slope=35"
    assert api.call("GET", path)[0] == 503  # a server without a weather copy
    server.snow_weather, server.clock, store._clock = Sky(), Clock(), Clock()
    st, got, _ = api.call("GET", path)
    assert st == 200 and got["elev"] == 2275 and got["people"] is None and 0 <= got["point"] < 5
    body = {**PLACE, "shown": got["point"], "by": "model", "point": 0, "ago": 600, "phone": "a" * 22}
    assert api.call("POST", "/day/snow", body)[0] == 200
    st, got, _ = api.call("POST", "/day/snow", {**body, "phone": "b" * 22})
    assert st == 200 and got["people"]["point"] == 0 and got["people"]["n"] == 2
    for bad in ("/day/snow", "/day/snow?lat=x&lon=13&run=r", "/day/snow?lat=nan&lon=13&run=r", "/day/snow?lat=47&lon=13"):
        assert api.call("GET", bad)[:2] == (400, {"error": "bad_place"})
    server.snow_weather.up = False
    st, why, headers = api.call("POST", "/day/snow", body)
    assert (st, why) == (503, {"error": "no_weather"}) and headers["Retry-After"] == "60"
    assert store._db.execute("select count(*) from snow_answers").fetchone()[0] == 2

    assert api.call("GET", "/day/admin/snow")[0] == 401
    token = signed_in(api, ec_k, b"cred-one")
    assert api.call("GET", "/day/admin/snow", token=token)[0] == 403
    store._owners.add(store.account_for_token(token))
    assert api.call("GET", "/day/admin/snow", token=token)[1]["answers"] == 2


def test_every_hour_of_the_sun_view(env):  # noqa: F811
    api, store, server = env
    server.snow_weather, server.clock, store._clock = Sky(), Clock(), Clock()
    path = "/day/snow?lat=47.2&lon=13&run=sun&aspect=180"
    now = api.call("GET", path)[1]["point"]
    st, got, _ = api.call("GET", path + "&hours=1")
    sky = weather(elev=2275)
    assert st == 200 and got["start"] == sky.start + (int((Clock.now - sky.start) // 3600) - 24) * 3600
    assert got["start"] + len(got["points"]) * 3600 == sky.start + len(sky.hours["rain"]) * 3600
    assert got["points"][24] == now
    server.snow_weather.up = False
    assert api.call("GET", path + "&hours=1")[:2] == (503, {"error": "no_weather"})


def test_an_hour_without_weather_has_no_word(store):
    sky = weather()
    now = int((NOON - sky.start) // 3600)
    sky.hours["temperature_2m"][now] = None
    points = store.snow_hours(PLACE, sky, NOON)["points"]
    assert points[24] is None and points[23] is not None


def test_no_word_in_summer():
    months = range(12)
    assert [has_season(NOON + m * 30.4 * 86400, 47) for m in months] == [True] * 5 + [False] * 4 + [True] * 3
    assert [has_season(NOON + m * 30.4 * 86400, -33) for m in months] == [False] * 5 + [True] * 5 + [False] * 2


def test_where_the_weather_comes_from():
    assert make_weather("").url == "http://127.0.0.1:8789" and make_weather(" http://10.0.0.1:1/ ").url == "http://10.0.0.1:1"
    assert make_weather("off") is None

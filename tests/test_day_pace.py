"""A person's own speeds: laying a day on the planner's slopes, what is kept, and who sees it."""
import json
import math
import sqlite3

import pytest

from day.pace import BANDS, DAYS_NEEDED, M_PER_DEG, PaceWatch, Slopes, area_at, band, compare, profile
from day.store import DayStore, StoreError
from tests.test_day_server import ec_k, env, rsa_k, signed_in  # noqa: F401  (fixtures too)
from tests.test_day_store import SECRET, fresh

LAT, LON = 47.2, 12.7


def at(down, side=0.0):
    """[lon, lat] this many metres south and east of the top."""
    return [LON + side / (M_PER_DEG * math.cos(math.radians(LAT))), LAT - down / M_PER_DEG]


def routes(*edges):
    """A route file with one straight slope per (from m, to m, planner's seconds, grade[, side])."""
    geoms = [[at(e[0], *e[4:]), at(e[1], *e[4:])] for e in edges]
    return {"format": 2, "nodes": [], "runs": [], "geoms": geoms,
            "edges": [[0, 1, 1, e[2], e[3], 0, 0, n] for n, e in enumerate(edges)]}


def run(*legs, side=0.0):
    """A recorded run from (metres, seconds) legs, a point every 5 s."""
    pts, down, t = [], 0.0, 0
    for metres, secs in legs:
        for i in range(0, secs, 5):
            lon, lat = at(down + metres * i / secs, side)
            pts.append([lat, lon, 2000 - (down + metres * i / secs) / 4, t + i])
        down, t = down + metres, t + secs
    lon, lat = at(down, side)
    return pts + [[lat, lon, 2000 - down / 4, t]]


def test_bands():
    assert [band(g) for g in (None, 0, 14.9, 15, 25, 39.9, 40, 90)] == [0, 0, 0, 1, 2, 2, 3, 3]
    assert len(BANDS) == 3


def test_a_slope_skied_from_end_to_end_is_compared():
    got = compare(run((1200, 120)), Slopes(routes((100, 1100, 200, 30))))
    took, planned, metres = got[2]
    assert took == pytest.approx(100, abs=3) and planned == 200 and metres == pytest.approx(1000, abs=1)
    assert [got[b] for b in (0, 1, 3)] == [[0, 0, 0]] * 3


@pytest.mark.parametrize("what,points,edge", [
    ("half of the slope", run((600, 60)), (100, 1100, 200, 30)),
    ("the slope beside it", run((1200, 120), side=60), (100, 1100, 200, 30)),
    ("up instead of down", run((1200, 120)), (1100, 100, 200, 30)),
    ("too short to tell", run((1200, 120)), (100, 150, 10, 30)),
    ("one point", run((1200, 120))[:1], (100, 1100, 200, 30)),
])
def test_what_is_not_compared(what, points, edge):
    assert compare(points, Slopes(routes(edge))) == [[0, 0, 0]] * 4, what


def test_a_pause_counts_for_a_minute():
    slopes = Slopes(routes((100, 1100, 200, 30)))
    moving = compare(run((1200, 120)), slopes)[2][0]
    long = compare(run((600, 60), (0, 300), (600, 60)), slopes)[2][0]
    assert 60 <= long - moving <= 85  # its ends are not sharp
    short = compare(run((600, 60), (0, 40), (600, 60)), slopes)[2][0]
    assert short - moving == pytest.approx(40, abs=3)


def test_a_recorder_that_sleeps_in_a_pause():
    pts = run((600, 60)) + [[p[0], p[1], p[2], p[3] + 300] for p in run((600, 60), (600, 60))[13:]]
    slopes = Slopes(routes((100, 1100, 200, 30)))
    assert compare(pts, slopes)[2][0] == pytest.approx(100 + 70, abs=15)


def test_slopes_that_share_a_stretch_count_once():
    got = compare(run((1200, 120)), Slopes(routes((100, 600, 100, 30), (100, 600, 100, 30, 5), (600, 1100, 100, 30))))
    assert got[2][1] == 200


def test_only_ski_edges_of_format_2():
    doc = routes((100, 1100, 200, 30))
    doc["edges"][0][2] = 0
    assert Slopes(doc).edges == []
    with pytest.raises(ValueError):
        Slopes({**doc, "format": 1})


def day(took, planned, metres=5000, b=2):
    return [[took, planned, metres] if i == b else [0, 0, 0] for i in range(4)]


def test_profile_needs_two_days():
    assert DAYS_NEEDED == 2
    assert profile([day(500, 1000)]) == {"days": 1, "factors": None, "kmh": None}
    assert profile([day(500, 1000), day(50, 100, metres=300)])["factors"] is None  # hardly any skiing
    got = profile([day(5000, 10000)] * 2)
    assert got["days"] == 2
    assert 0.5 < got["factors"][2] < 0.6  # pulled a little towards the shared speed
    assert got["factors"][2] < got["factors"][0] < 1  # a band without skiing follows the whole
    assert got["kmh"] == [None, None, 3.6, None]


def test_profile_stays_within_bounds():
    assert min(profile([day(1, 10**6)] * 2)["factors"]) == 0.3
    assert max(profile([day(10**7, 1000)] * 2)["factors"]) == 3.0


def test_area_at_takes_the_smallest():
    areas = [["a", 12, 47, 13, 48, "big1"], ["b", 12.6, 47.1, 12.8, 47.3, "small1"]]
    assert area_at(areas, LAT, LON) == "small1"
    assert area_at(areas, 47.9, 12.1) == "big1"
    assert area_at(areas, 40, 0) is None


# the store and the watch

@pytest.fixture
def store(tmp_path):
    return DayStore(str(tmp_path / "data"), SECRET, {"owner1"})


def put(store, account, points=None, date=None, start=0):
    start += put.n * 10**6
    put.n += 1
    parts = [{"points": points or run((2400, 240)), "drop": 500, "length": 2400}]
    return store.add_upload(account, "9.9.9.%d" % (put.n % 250), fresh(), {
        "parts": parts, "season": "2026-27", "dropped_jumps": 0, "left_out": [], "start": start}, date=date)["id"]


put.n = 1


class Site:
    def __init__(self):
        self.manifest = {"speed": "v/1/speed.json", "routes": "v/1/routes.json"}
        self.files = {"v/1/routes.json": routes((100, 2300, 440, 30))}
        self.reads = []

    def get(self, path):
        self.reads.append(path)
        return self.files.get(path)

    def watch(self, store, **kw):
        return PaceWatch(store, lambda: self.manifest, self.get, **kw)


def test_two_days_make_a_speed(store):
    me, other, site = store.create_account("1.1.1.1"), store.create_account("1.1.1.2"), Site()
    put(store, me, date="2026-12-20")
    assert store.speed_of(me) == {"on": True, "needed": 2, "waiting": True, "days": 0, "factors": None, "kmh": None}
    assert site.watch(store).tick() == 1
    assert store.speed_of(me)["days"] == 1 and store.speed_of(me)["factors"] is None
    put(store, me, date="2026-12-20")  # the second half of the same day
    site.watch(store).tick()
    assert store.speed_of(me)["days"] == 1
    put(store, me, date="2026-12-21")
    site.watch(store).tick()
    got = store.speed_of(me)
    assert got["days"] == 2 and not got["waiting"] and got["factors"][2] < 1 and got["kmh"][2] == pytest.approx(36, abs=1)
    assert store.speed_of(other)["days"] == 0


def test_the_watch_reads_nothing_while_no_day_waits(store):
    me, site = store.create_account("1.1.1.1"), Site()
    watch = site.watch(store)
    assert watch.tick() == 0 and site.reads == []
    put(store, me)
    assert watch.tick() == 1 and site.reads == ["v/1/routes.json"]
    assert watch.tick() == 0 and len(site.reads) == 1


def test_new_shared_speeds_compare_all_days_again(store):
    me, site = store.create_account("1.1.1.1"), Site()
    put(store, me)
    site.watch(store).tick()
    site.manifest = {"speed": "v/2/speed.json", "routes": "v/2/routes.json"}
    site.files["v/2/routes.json"] = routes((100, 2300, 220, 30))
    assert site.watch(store).tick() == 1
    assert json.loads(store._db.execute("select pace from uploads").fetchone()[0])[2][1] == 220
    assert site.watch(store).tick() == 0


def test_a_file_that_cannot_be_read_waits_and_does_not_hold_up_the_others(store, capsys):
    me, site = store.create_account("1.1.1.1"), Site()
    site.manifest["routeseu"] = "v/1/routes-eu.json"
    site.files["v/1/routes-eu.json"] = {"format": 1, "areas": [["x", 6, 45, 7, 46, "gone"], ["y", 6, 45, 7, 46, "../../bad"]]}
    away = put(store, me, points=[[45.5 - i / 1000, 6.5, 2000 - i, i * 10] for i in range(20)])
    put(store, me)
    assert site.watch(store).tick() == 1
    assert store.pace_due("v/1/speed.json") == [away]
    assert "routes/eu/gone.json" in site.reads and not any("bad" in r for r in site.reads)
    site.files["v/1/routes.json"] = None
    assert site.watch(store).tick() == 0 and store.pace_waits()
    assert "pace OSError" in capsys.readouterr().err


def test_the_work_stops_after_a_while(store):
    me, site = store.create_account("1.1.1.1"), Site()
    for _ in range(3):
        put(store, me)
    times = iter([0, 100, 200, 300, 400])
    assert site.watch(store, clock=lambda: next(times)).tick() == 1
    assert store.pace_waits()


def two_days(store, site):
    me = store.create_account("1.1.1.1")
    ids = [put(store, me), put(store, me)]
    site.watch(store).tick()
    assert store.speed_of(me)["factors"]
    return me, ids


def test_switched_off_nothing_is_kept_or_made(store):
    site = Site()
    me, _ = two_days(store, site)
    store.set_speed_on(me, False)
    assert store._db.execute("select count(*) from uploads where pace is not null or pace_key is not null").fetchone() == (0,)
    put(store, me)
    assert not store.pace_waits() and site.watch(store).tick() == 0
    assert store.speed_of(me) == {"on": False, "needed": 2, "waiting": False, "days": 0, "factors": None, "kmh": None}
    store.set_speed_on(me, True)
    assert site.watch(store).tick() == 3 and store.speed_of(me)["days"] == 3


def test_not_my_skiing(store):
    site = Site()
    me, ids = two_days(store, site)
    store.set_mine(ids[0], me, False)
    assert store.speed_of(me)["days"] == 1 and not store.pace_waits()
    assert [u["mine"] for u in store.uploads_of(me)] == [False, True]
    store.set_mine(ids[0], me, True)
    site.watch(store).tick()
    assert store.speed_of(me)["days"] == 2
    with pytest.raises(StoreError) as e:
        store.set_mine(ids[0], store.create_account("1.1.1.2"), False)
    assert e.value.status == 403
    with pytest.raises(StoreError) as e:
        store.set_mine("nope", me, False)
    assert e.value.status == 404


def test_a_deleted_day_takes_its_share_with_it(store):
    me, ids = two_days(store, Site())
    store.delete_upload(ids[0], me)
    assert store.speed_of(me)["days"] == 1


def test_a_day_that_changed_is_compared_again(store):
    site = Site()
    me, ids = two_days(store, site)
    texts, _ = store.pace_points(ids[0])
    store._db.execute("update parts set points=? where upload=?", (json.dumps(run((2000, 100))), ids[0]))
    assert store.pace_due("v/1/speed.json") == [ids[0]]
    store.set_pace(ids[0], texts, "v/1/speed.json", [[1, 1, 1]] * 4)  # worked out from the old points
    assert store.pace_waits()


@pytest.mark.parametrize("off_in", ["keep", "gone"])
def test_joined_accounts_stay_off(store, off_in):
    site = Site()
    keep, _ = two_days(store, site)
    gone = store.create_account("1.1.1.2")
    put(store, gone)
    site.watch(store).tick()
    store.set_speed_on({"keep": keep, "gone": gone}[off_in], False)
    store.merge_accounts(keep, gone)
    assert store.speed_of(keep)["on"] is False
    assert store._db.execute("select count(*) from uploads where pace is not null").fetchone() == (0,)


def test_the_export_holds_nothing_of_it(store):
    before = store.create_account("1.1.1.1")
    put(store, before)
    plain = b"".join(store.export_stream())
    Site().watch(store).tick()
    assert b"".join(store.export_stream()) == plain


def test_an_older_database_gets_the_columns(tmp_path):
    path = tmp_path / "data"
    s = DayStore(str(path), SECRET, set())
    me = s.create_account("1.1.1.1")
    put(s, me)
    s.close()
    db = sqlite3.connect(path / "day.db")
    for when in ("insert", "delete", "update"):
        db.execute(f"drop trigger pace_{when}")
    for table, column in (("uploads", "pace"), ("uploads", "pace_key"), ("uploads", "not_mine"), ("accounts", "pace_off")):
        db.execute(f"alter table {table} drop column {column}")
    db.commit()
    db.close()
    s = DayStore(str(path), SECRET, set())
    assert Site().watch(s).tick() == 1 and s.speed_of(me)["days"] == 1


def test_over_http(env, ec_k):  # noqa: F811
    api, *_ = env
    assert api.call("GET", "/day/speed")[0] == 401
    token = signed_in(api, ec_k, b"cred-pace")
    st, got, _ = api.call("GET", "/day/speed", token=token)
    assert st == 200 and got == {"on": True, "needed": 2, "waiting": False, "days": 0, "factors": None, "kmh": None}
    assert api.call("POST", "/day/speed", {"on": "no"}, token)[0] == 400
    st, got, _ = api.call("POST", "/day/speed", {"on": False}, token)
    assert st == 200 and got["on"] is False
    assert api.call("POST", "/day/uploads/nope/mine", {"mine": False}, token)[0] == 404
    assert api.call("POST", "/day/uploads/nope/mine", {}, token)[0] == 400

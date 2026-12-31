"""Live group server: store rules with a fake clock, then the HTTP layer on an ephemeral port."""
import json
import threading
import time
import urllib.error
import urllib.request

import pytest

from live.server import LiveError, Store, _public_id, make_server, sweep_once

M1 = "A" * 22
M2 = "B" * 22
ORIGIN = "https://siterkep.hu"


class Clock:
    def __init__(self, t=1_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


def body(member=M1, name="Anna", lat=47.5, lon=19.0, acc=12.0):
    return {"member": member, "name": name, "lat": lat, "lon": lon, "acc": acc}


def meet_body(member=M1, **over):
    return {"member": member, "lat": 47.2, "lon": 12.7, "label": "Top", "mode": "blue", "noLifts": True, **over}


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def store(clock):
    return Store(clock=clock)


def err(fn, *args):
    with pytest.raises(LiveError) as e:
        fn(*args)
    return e.value


def test_create_and_post_round_trip(store, clock):
    gid = store.create("1.1.1.1")
    assert len(gid) == 22
    out = store.post(gid, body(), "1.1.1.1")
    assert abs(out["now"] - time.time()) < 5
    assert out["members"] == [
        {"id": M1, "name": "Anna", "lat": 47.5, "lon": 19.0, "acc": 12.0, "age": 0, "eta": None}
    ]


def test_second_member_sees_first(store, clock):
    gid = store.create("ip")
    store.post(gid, body(M1, "Anna"), "ip")
    clock.t += 7
    out = store.post(gid, body(M2, "Bela", 47.6, 19.1), "ip")
    by_id = {m["id"]: m for m in out["members"]}
    assert set(by_id) == {_public_id(gid, M1), M2}
    assert by_id[_public_id(gid, M1)]["age"] == 7
    assert by_id[M2]["age"] == 0


def test_null_position_joins_without_coords(store):
    gid = store.create("ip")
    out = store.post(gid, body(lat=None, lon=None, acc=None), "ip")
    m = out["members"][0]
    assert (m["lat"], m["lon"], m["acc"]) == (None, None, None)
    assert m["name"] == "Anna"


@pytest.mark.parametrize(
    "patch",
    [
        {"lat": 91},
        {"lat": -91},
        {"lon": 181},
        {"lon": "x"},
        {"lat": float("nan")},
        {"lon": float("inf")},
        {"lat": 47.5, "lon": None},
        {"lat": True},
        {"acc": -1},
        {"acc": "x"},
    ],
)
def test_bad_coordinates_400(store, patch):
    gid = store.create("ip")
    b = body()
    b.update(patch)
    assert err(store.post, gid, b, "ip").status == 400


def test_name_rules(store, clock):
    gid = store.create("ip")
    out = store.post(gid, body(name="  Anna  "), "ip")
    assert out["members"][0]["name"] == "Anna"
    assert err(store.post, gid, body(M2, name="   "), "ip").status == 400
    assert err(store.post, gid, body(M2, name=""), "ip").status == 400
    assert err(store.post, gid, body(M2, name="x" * 25), "ip").status == 400
    assert err(store.post, gid, body(M2, name=5), "ip").status == 400
    store.post(gid, body(M2, name="x" * 24), "ip")


def test_bad_ids_400(store):
    gid = store.create("ip")
    assert err(store.post, "short", body(), "ip").status == 400
    assert err(store.post, "!" * 22, body(), "ip").status == 400
    assert err(store.post, gid, body(member="short"), "ip").status == 400
    assert err(store.post, gid, body(member="é" * 22), "ip").status == 400
    assert err(store.post, gid, ["not", "a", "dict"], "ip").status == 400
    assert err(store.leave, "short", M1).status == 400
    assert err(store.leave, gid, "short").status == 400


def test_unknown_group_404_ended_after_window(store, clock):
    clock.t += 43201
    e = err(store.post, "C" * 22, body(), "ip")
    assert (e.status, e.code) == (404, "ended")


def test_unknown_group_recreated_within_window(store, clock):
    clock.t += 43200
    out = store.post("C" * 22, body(), "ip")
    assert [m["id"] for m in out["members"]] == [M1]
    clock.t += 5
    out = store.post("C" * 22, body(M2, "Bela"), "ip")
    assert {m["id"] for m in out["members"]} == {_public_id("C" * 22, M1), M2}


def test_recreation_counts_toward_create_limit(store, clock):
    for i in range(10):
        store.post(f"{i:022d}", body(), "ip")
    e = err(store.post, "C" * 22, body(), "ip")
    assert e.status == 429 and e.retry_after >= 1
    store.post("C" * 22, body(), "other-ip")


def test_recreation_respects_group_cap(clock):
    s = Store(clock=clock)
    for i in range(5000):
        s.create(f"ip{i}")
    assert err(s.post, "C" * 22, body(), "fresh").status == 503


def test_31st_member_409(store, clock):
    gid = store.create("ip")
    for i in range(30):
        store.post(gid, body(member=f"{i:022d}"), "ip")
    e = err(store.post, gid, body(member="Z" * 22), "ip")
    assert e.status == 409
    clock.t += 5
    # an existing member can still post
    store.post(gid, body(member=f"{0:022d}"), "ip")


def test_post_rate_limit_429(store, clock):
    gid = store.create("ip")
    store.post(gid, body(), "ip")
    clock.t += 3
    e = err(store.post, gid, body(), "ip")
    assert e.status == 429
    assert e.retry_after == 2
    clock.t += 2
    store.post(gid, body(), "ip")


def test_create_rate_limit(store, clock):
    for _ in range(10):
        store.create("9.9.9.9")
    assert err(store.create, "9.9.9.9").status == 429
    store.create("8.8.8.8")
    clock.t += 3601
    store.create("9.9.9.9")


def test_group_cap(clock):
    s = Store(clock=clock)
    for i in range(5000):
        s.create(f"ip{i}")
    assert err(s.create, "another").status == 503


def test_member_expires_after_600s(store, clock):
    gid = store.create("ip")
    store.post(gid, body(M1, "Anna"), "ip")
    clock.t += 601
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert [m["id"] for m in out["members"]] == [M2]
    store.sweep()
    assert len(store.groups[gid]["members"]) == 1


def test_member_alive_at_600s(store, clock):
    gid = store.create("ip")
    store.post(gid, body(M1), "ip")
    clock.t += 600
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert {m["id"] for m in out["members"]} == {_public_id(gid, M1), M2}


def test_group_expires_after_43200s(store, clock):
    gid = store.create("ip")
    store.post(gid, body(), "ip")
    clock.t += 43201
    e = err(store.post, gid, body(), "ip")
    assert (e.status, e.code) == (404, "ended")


def test_sweep_drops_expired_group(store, clock):
    gid = store.create("ip")
    store.post(gid, body(), "ip")
    clock.t += 43201
    store.sweep()
    assert gid not in store.groups


def test_posts_keep_group_alive(store, clock):
    gid = store.create("ip")
    for _ in range(3):
        clock.t += 30000
        store.post(gid, body(), "ip")
    store.sweep()
    assert gid in store.groups


def test_leave_removes_member(store, clock):
    gid = store.create("ip")
    store.post(gid, body(M1), "ip")
    store.post(gid, body(M2, "Bela"), "ip")
    store.leave(gid, M1)
    clock.t += 5
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert [m["id"] for m in out["members"]] == [M2]
    store.leave(gid, M1)  # idempotent
    store.leave("C" * 22, M1)  # unknown group is fine


# ---- HTTP layer ----


@pytest.fixture
def base():
    srv = make_server(0, [ORIGIN], Store())
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


def call(url, method="GET", data=None, headers=None, raw=None):
    payload = raw if raw is not None else (json.dumps(data).encode() if data is not None else None)
    req = urllib.request.Request(url, data=payload, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            return r.status, r.read(), r.headers
    except urllib.error.HTTPError as e:
        return e.code, e.read(), e.headers


def test_http_round_trip(base):
    status, raw, h = call(base + "/g", "POST")
    assert status == 201
    assert h["Cache-Control"] == "no-store"
    assert h["Content-Type"].startswith("application/json")
    gid = json.loads(raw)["group"]
    status, raw, _ = call(f"{base}/g/{gid}", "POST", body())
    assert status == 200
    out = json.loads(raw)
    assert out["members"][0]["id"] == M1 and out["members"][0]["age"] == 0
    status, raw, _ = call(f"{base}/g/{gid}/{M1}", "DELETE")
    assert (status, raw) == (204, b"")
    status, raw, _ = call(f"{base}/g/{'C' * 22}", "POST", body())
    assert status == 200  # unknown id soon after start: recreated


def test_http_unknown_group_ended_after_window():
    clock = Clock()
    srv = make_server(0, [ORIGIN], Store(clock=clock))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        clock.t += 43201
        status, raw, _ = call(f"http://127.0.0.1:{srv.server_address[1]}/g/{'C' * 22}", "POST", body())
        assert status == 404 and json.loads(raw) == {"error": "ended"}
    finally:
        srv.shutdown()
        srv.server_close()


def test_http_errors(base):
    gid = json.loads(call(base + "/g", "POST")[1])["group"]
    assert call(f"{base}/g/{gid}", "POST", raw=b"not json")[0] == 400
    assert call(f"{base}/g/{gid}", "POST", raw=b'{"member": NaN}')[0] == 400
    assert call(f"{base}/nope")[0] == 404
    call(f"{base}/g/{gid}", "POST", body())
    status, _, h = call(f"{base}/g/{gid}", "POST", body())
    assert status == 429 and int(h["Retry-After"]) >= 1


def test_body_over_1024_413(base):
    gid = json.loads(call(base + "/g", "POST")[1])["group"]
    status, raw, _ = call(f"{base}/g/{gid}", "POST", raw=b"x" * 1025)
    assert status == 413


def test_cors_allowed_origin_echoed(base):
    status, _, h = call(base + "/health", headers={"Origin": ORIGIN})
    assert h["Access-Control-Allow-Origin"] == ORIGIN
    assert "Origin" in h["Vary"]


def test_cors_other_origin_absent(base):
    status, _, h = call(base + "/health", headers={"Origin": "https://evil.example"})
    assert status == 200
    assert h["Access-Control-Allow-Origin"] is None
    assert "Origin" in h["Vary"]


def test_options_preflight_204(base):
    status, raw, h = call(
        base + "/g/" + "A" * 22,
        "OPTIONS",
        headers={"Origin": ORIGIN, "Access-Control-Request-Method": "POST"},
    )
    assert (status, raw) == (204, b"")
    assert h["Access-Control-Allow-Origin"] == ORIGIN
    assert "POST" in h["Access-Control-Allow-Methods"]
    assert "Content-Type" in h["Access-Control-Allow-Headers"]


def test_health(base):
    status, raw, _ = call(base + "/health")
    assert (status, raw) == (200, b"ok")


def test_health_answers_a_monitor_that_asks_with_head(base):
    status, raw, h = call(base + "/health", method="HEAD")
    assert (status, raw, h["Content-Length"]) == (200, b"", "2")
    assert call(base + "/g", method="HEAD")[0] == 405


def test_server_errors_are_not_logged(capsys):
    srv = make_server(0, [ORIGIN], Store())
    try:
        try:
            raise BrokenPipeError("client went away")
        except BrokenPipeError:
            srv.handle_error(None, ("127.0.0.1", 1))
    finally:
        srv.server_close()
    out = capsys.readouterr()
    assert out.err == "" and out.out == ""


@pytest.mark.parametrize("bad", ["An\x00na", "Anna\u202e", "\u202eannA", "A\nB", "A\u200bB", "A\x7fB", "A\u2066B"])
def test_name_rejects_control_and_format_characters(store, bad):
    gid = store.create("ip")
    assert err(store.post, gid, body(name=bad), "ip").status == 400
    assert store.post(gid, body(name="Ágnes Ű"), "ip")["members"][0]["name"] == "Ágnes Ű"


def test_post_without_eta_still_works(store):          # old-style client
    out = store.post(store.create("ip"), body(), "ip")
    assert out["members"][0]["eta"] is None and out["meet"] is None


def test_eta_round_trip_and_bounds(store, clock):
    gid = store.create("ip")
    assert store.post(gid, {**body(), "eta": 360}, "ip")["members"][0]["eta"] == 360
    clock.t += 5
    assert store.post(gid, {**body(), "eta": 0}, "ip")["members"][0]["eta"] == 0
    clock.t += 5
    assert store.post(gid, {**body(), "eta": 86400}, "ip")["members"][0]["eta"] == 86400
    clock.t += 5
    assert store.post(gid, {**body(), "eta": None}, "ip")["members"][0]["eta"] is None


@pytest.mark.parametrize("bad", [-1, 86401, 1.5, "5", True, [], {}])
def test_eta_validation_400(store, bad):
    assert err(store.post, store.create("ip"), {**body(), "eta": bad}, "ip").status == 400


def test_eta_dropped_with_position(store, clock):
    gid = store.create("ip")
    store.post(gid, {**body(M1), "eta": 100}, "ip")
    clock.t += 601
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert [m["id"] for m in out["members"]] == [M2]
    clock.t += 5
    assert store.post(gid, body(M1), "ip")["members"][0]["eta"] is None   # M1 re-added without the old eta


def test_set_meet_round_trip_and_age(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 5
    out = store.set_meet(gid, meet_body(label="  Gipfelbahn top "))
    assert out["meet"] == {"lat": 47.2, "lon": 12.7, "label": "Gipfelbahn top", "mode": "blue",
                           "noLifts": True, "by": M1, "age": 0}
    clock.t += 30
    assert store.post(gid, body(M2, "Bela"), "ip")["meet"]["age"] == 30


def test_set_meet_defaults(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 5
    m = store.set_meet(gid, {"member": M1, "lat": 47.2, "lon": 12.7})["meet"]
    assert (m["label"], m["mode"], m["noLifts"]) == ("", "fastest", False)


def test_replace_and_clear_reset_etas(store, clock):
    gid = store.create("ip")
    store.post(gid, {**body(M1), "eta": 100}, "ip"); store.post(gid, {**body(M2, "Bela"), "eta": 200}, "ip")
    clock.t += 5
    out = store.set_meet(gid, meet_body(M2, label="B"))          # replaces: by changes, etas reset
    assert out["meet"]["by"] == M2 and [m["eta"] for m in out["members"]] == [None, None]
    clock.t += 5
    store.post(gid, {**body(M1), "eta": 50}, "ip")
    store.clear_meet(gid, M1)
    clock.t += 5
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert out["meet"] is None and all(m["eta"] is None for m in out["members"])


def test_non_member_and_unknown_group_403(store):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    assert err(store.set_meet, gid, meet_body(M2)).status == 403
    assert err(store.clear_meet, gid, M2).status == 403
    assert err(store.set_meet, "C" * 22, meet_body()).status == 403      # unknown group: phones recreate it by posting


@pytest.mark.parametrize("patch,code", [
    ({"label": "x" * 41}, "bad_label"), ({"label": "a\u202eb"}, "bad_label"), ({"label": "a\nb"}, "bad_label"),
    ({"label": 5}, "bad_label"), ({"mode": "green"}, "bad_request"), ({"noLifts": "yes"}, "bad_request"),
    ({"lat": 91}, "bad_request"), ({"lon": "x"}, "bad_request"), ({"lat": None}, "bad_request"),
])
def test_set_meet_validation(store, patch, code):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    e = err(store.set_meet, gid, meet_body(**patch))
    assert (e.status, e.code) == (400, code)


def test_label_boundary_40_ok_and_emoji_counts_as_one(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 5
    assert store.set_meet(gid, meet_body(label="x" * 40))["meet"]["label"] == "x" * 40
    clock.t += 5
    assert store.set_meet(gid, meet_body(label="\U0001F3BF" * 40))["meet"]["label"] == "\U0001F3BF" * 40


def test_meet_expires_after_3h(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 5
    store.set_meet(gid, meet_body())
    clock.t += 10800
    assert store.post(gid, body(M1), "ip")["meet"] is not None      # alive at exactly 3 h
    clock.t += 6                                                     # 10 806 s after it was set
    assert store.post(gid, body(M1), "ip")["meet"] is None


def test_sweep_drops_expired_meet(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 5
    store.set_meet(gid, meet_body())
    clock.t += 10801
    store.sweep()
    assert store.groups[gid]["meet"] is None


def test_meet_shares_rate_limit_with_posts(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 3
    e = err(store.set_meet, gid, meet_body()); assert (e.status, e.retry_after) == (429, 2)
    clock.t += 2
    store.set_meet(gid, meet_body())
    clock.t += 3
    assert err(store.post, gid, body(M1), "ip").status == 429       # the PUT counts against posting


def test_set_meet_does_not_refresh_position_age(store, clock):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    clock.t += 6
    store.set_meet(gid, meet_body(M1))
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert next(m for m in out["members"] if m["id"] == _public_id(gid, M1))["age"] == 6


@pytest.fixture
def clocked_base(clock):
    srv = make_server(0, [ORIGIN], Store(clock=clock))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


def test_http_meet_round_trip(clocked_base, clock):
    base = clocked_base
    _, raw, _ = call(base + "/g", "POST")
    gid = json.loads(raw)["group"]
    call(f"{base}/g/{gid}", "POST", body(M1))
    clock.t += 5
    status, raw, _ = call(f"{base}/g/{gid}/meet", "PUT", meet_body(M1))
    assert status == 200 and json.loads(raw)["meet"]["by"] == M1
    assert call(f"{base}/g/{gid}/meet?member={M2}", "DELETE")[0] == 403
    assert call(f"{base}/g/{gid}/meet?member=bad", "DELETE")[0] == 400
    assert call(f"{base}/g/{gid}/meet", "DELETE")[0] == 400
    assert call(f"{base}/g/{gid}/meet", "PUT", raw=b"not json")[0] == 400
    assert call(f"{base}/g/{gid}/meet", "PUT", raw=b"x" * 1025)[0] == 413
    status, raw, _ = call(f"{base}/g/{gid}/meet?member={M1}", "DELETE")
    assert (status, raw) == (204, b"")


def test_preflight_allows_put(base):
    _, _, h = call(base + "/g/" + "A" * 22 + "/meet", "OPTIONS",
                   headers={"Origin": ORIGIN, "Access-Control-Request-Method": "PUT"})
    assert "PUT" in h["Access-Control-Allow-Methods"] and "DELETE" in h["Access-Control-Allow-Methods"]


def test_delete_member_path_still_leaves(base):
    _, raw, _ = call(base + "/g", "POST")
    gid = json.loads(raw)["group"]
    call(f"{base}/g/{gid}", "POST", body(M1))
    assert call(f"{base}/g/{gid}/{M1}", "DELETE")[0] == 204
    _, raw, _ = call(f"{base}/g/{gid}", "POST", body(M2, "Bela"))
    assert [m["id"] for m in json.loads(raw)["members"]] == [M2]


# -- what the others see, what a fault does --

def test_only_the_asker_is_shown_by_its_own_id(store, clock):
    gid = store.create("ip")
    store.post(gid, body(M1), "ip")
    clock.t += 6
    store.set_meet(gid, meet_body(M1))
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert M1 not in json.dumps(out)                       # B cannot post as Anna, nor remove Anna
    anna = _public_id(gid, M1)
    assert {m["id"] for m in out["members"]} == {anna, M2} and out["meet"]["by"] == anna
    store.leave(gid, anna)
    clock.t += 6
    mine = store.post(gid, body(M1), "ip")
    assert {m["id"] for m in mine["members"]} == {M1, _public_id(gid, M2)} and mine["meet"]["by"] == M1
    assert _public_id("C" * 22, M1) != anna                # and is somebody else in every group


@pytest.mark.parametrize("name", [
    "Anna \U0001F3C2\U0001F3FD\u200d\u2640\ufe0f", "\U0001F468\u200d\U0001F469\u200d\U0001F467",
    "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645", "\u0915\u094d\u200d\u0937",
    "A \U0001F3F4\U000E0067\U000E0062\U000E0065\U000E006E\U000E0067\U000E007F"])
def test_joined_emoji_and_names_with_joiners_are_names(store, name):
    gid = store.create("ip")
    assert store.post(gid, body(name=name), "ip")["members"][0]["name"] == name


def test_the_first_position_need_not_wait(store, clock):
    gid = store.create("ip")
    store.post(gid, body(lat=None, lon=None, acc=None), "ip")
    clock.t += 1
    assert store.post(gid, body(), "ip")["members"][0]["lat"] == 47.5
    assert err(store.post, gid, body(), "ip").status == 429     # once


def test_the_clock_never_steps_back():
    assert Store().clock is time.monotonic


def test_a_number_with_hundreds_of_digits_is_a_bad_request(base):
    raw = json.dumps(body()).replace("47.5", "1" * 400).encode()
    status, _, _ = call(f"{base}/g/{'C' * 22}", "POST", raw=raw)
    assert status == 400


def test_an_unexpected_error_answers_500_and_is_reported_without_the_group(base, monkeypatch, capsys):
    monkeypatch.setattr(Store, "post", lambda *a: {}["secret-name"])
    status, raw, _ = call(f"{base}/g/{'C' * 22}", "POST", body())
    assert status == 500 and json.loads(raw) == {"error": "server_error"}
    said = capsys.readouterr().err
    assert "KeyError" in said and "POST g" in said
    assert "C" * 22 not in said and "secret-name" not in said and "127.0.0.1" not in said


def test_the_cleaning_goes_on_after_an_error(store, clock, capsys):
    class Broken:
        def sweep(self):
            raise RuntimeError("x")
    store.create("ip")
    clock.t += 43201
    sweep_once((Broken(), store))
    assert store.groups == {} and "RuntimeError" in capsys.readouterr().err


def test_many_phones_can_connect_at_once():
    srv = make_server(0, [ORIGIN], Store())
    assert srv.request_queue_size >= 100
    srv.server_close()


# -- a group splits up and meets again --

VIA = [[47.21, 12.71], [47.22, 12.72]]


def split_group(store, clock, **over):
    """Two people; the first sets a place with an easier and a harder way. -> (group, the split's id)"""
    gid = store.create("ip")
    store.post(gid, body(M1), "ip")
    store.post(gid, body(M2, "Bela"), "ip")
    clock.t += 5
    out = store.set_meet(gid, meet_body(split={"via": VIA}, **over))
    clock.t += 5
    return gid, out["meet"]["split"]["id"]


def going(member, sid, way="hard", **over):
    return {**body(member, "Anna" if member == M1 else "Bela"), "pick": {"split": sid, "way": way}, **over}


def of(out, name):
    return next(m for m in out["members"] if m["name"] == name)


def test_a_split_goes_to_everybody_and_the_ways_come_back(store, clock):
    gid, sid = split_group(store, clock)
    out = store.post(gid, going(M1, sid, eta=540), "ip")
    assert out["split"] is True and out["meet"]["split"] == {"id": sid, "via": VIA} and out["meet"]["mode"] == "blue"
    clock.t += 40
    out = store.post(gid, body(M2, "Bela"), "ip")
    assert (of(out, "Anna")["way"], of(out, "Anna")["due"], of(out, "Anna")["there"]) == ("hard", 500, False)
    assert "way" not in of(out, "Bela")


def test_the_expected_time_passes_and_somebody_arrives(store, clock):
    gid, sid = split_group(store, clock)
    store.post(gid, going(M1, sid, eta=60), "ip")
    clock.t += 90
    assert of(store.post(gid, body(M2, "Bela"), "ip"), "Anna")["due"] == -30
    assert of(store.post(gid, going(M1, sid, eta=0), "ip"), "Anna")["there"] is True


def test_an_update_that_knows_no_time_keeps_the_last_one_but_not_of_another_way(store, clock):
    gid, sid = split_group(store, clock)
    store.post(gid, going(M1, sid, eta=600), "ip")
    clock.t += 100
    assert of(store.post(gid, going(M1, sid), "ip"), "Anna")["due"] == 500
    clock.t += 5
    m = of(store.post(gid, going(M1, sid, "easy"), "ip"), "Anna")
    assert (m["way"], m["due"], m["there"]) == ("easy", None, False)


def test_a_phone_in_a_pocket_loses_its_position_but_not_its_way(store, clock):
    gid, sid = split_group(store, clock)
    store.post(gid, going(M1, sid, eta=900), "ip")
    clock.t += 700
    store.sweep()
    m = of(store.post(gid, body(M2, "Bela"), "ip"), "Anna")
    assert (m["lat"], m["lon"], m["acc"], m["eta"]) == (None, None, None, None)
    assert (m["way"], m["due"], m["age"]) == ("hard", 200, 700)
    clock.t += 5
    assert of(store.post(gid, going(M1, sid), "ip"), "Anna")["lat"] == 47.5  # back: still a member


def test_who_has_not_chosen_goes_after_ten_minutes_as_before(store, clock):
    gid, sid = split_group(store, clock)
    store.post(gid, body(M2, "Bela"), "ip")
    clock.t += 601
    assert [m["name"] for m in store.post(gid, going(M1, sid), "ip")["members"]] == ["Anna"]


def test_the_ways_go_with_the_meeting_point(store, clock):
    for end in ("clear", "replace", "expire"):
        gid, sid = split_group(store, clock)
        store.post(gid, going(M1, sid, eta=900), "ip")
        clock.t += 700
        store.post(gid, body(M2, "Bela"), "ip")
        clock.t += 5
        if end == "clear":
            store.clear_meet(gid, M2)
        elif end == "replace":
            store.set_meet(gid, meet_body(M2))
        else:
            clock.t += 10800
        clock.t += 5
        assert [m["name"] for m in store.post(gid, body(M2, "Bela"), "ip")["members"]] == ["Bela"], end


def test_a_choice_for_an_earlier_split_is_none(store, clock):
    gid, old = split_group(store, clock)
    store.set_meet(gid, meet_body(split={"via": VIA}))
    clock.t += 5
    out = store.post(gid, going(M1, old, eta=60), "ip")
    assert "way" not in of(out, "Anna") and out["meet"]["split"]["id"] != old


@pytest.mark.parametrize("patch", [
    {"split": {}}, {"split": 5}, {"split": {"via": []}}, {"split": {"via": VIA * 3}}, {"split": {"via": [[47.2]]}},
    {"split": {"via": [[91, 12]]}}, {"split": {"via": [["47", 12]]}}, {"split": {"via": VIA}, "mode": "fastest"},
])
def test_a_malformed_split_is_refused(store, patch):
    gid = store.create("ip"); store.post(gid, body(M1), "ip")
    assert err(store.set_meet, gid, meet_body(**patch)).code == "bad_request"


@pytest.mark.parametrize("pick", [5, {}, {"split": 1, "way": "easy"}, {"split": "x", "way": "middle"}, {"split": "x"}])
def test_a_malformed_choice_is_refused(store, pick):
    assert err(store.post, store.create("ip"), {**body(), "pick": pick}, "ip").code == "bad_request"


def test_the_longest_split_fits_a_request(base):
    b = meet_body(label="\U0001F3BF" * 40, split={"via": [[-47.123456, -112.123456]] * 5})
    assert len(json.dumps(b).encode()) < 1024

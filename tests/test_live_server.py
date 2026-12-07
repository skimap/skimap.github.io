"""Live group server: store rules with a fake clock, then the HTTP layer on an ephemeral port."""
import json
import threading
import urllib.error
import urllib.request

import pytest

from live.server import LiveError, Store, make_server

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
    assert out["now"] == int(clock.t)
    assert out["members"] == [
        {"id": M1, "name": "Anna", "lat": 47.5, "lon": 19.0, "acc": 12.0, "age": 0}
    ]


def test_second_member_sees_first(store, clock):
    gid = store.create("ip")
    store.post(gid, body(M1, "Anna"), "ip")
    clock.t += 7
    out = store.post(gid, body(M2, "Bela", 47.6, 19.1), "ip")
    by_id = {m["id"]: m for m in out["members"]}
    assert set(by_id) == {M1, M2}
    assert by_id[M1]["age"] == 7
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
    assert {m["id"] for m in out["members"]} == {M1, M2}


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
    assert {m["id"] for m in out["members"]} == {M1, M2}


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

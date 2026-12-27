"""What Account shows of the daily limits: the same counts that refuse an upload, a report or a name."""
import pytest

from day.names import NAMES_PER_ACCOUNT, NAMES_PER_IP
from day.store import REPORTS_PER_ACCOUNT, UPLOADS_PER_ACCOUNT, UPLOADS_PER_IP, StoreError
from tests.test_day_shortcut import make_key, person, send, world  # noqa: F401 (world is a fixture)

IP = {"X-Forwarded-For": "7.7.7.7"}


def limits(api, token, headers=IP):
    st, out, _ = api.call("GET", "/day/limits", token=token, headers=headers)
    assert st == 200
    return out


def rows(group):
    return {r["what"]: (r["used"], r["max"]) for r in group}


def name(store, account, n, ip="7.7.7.7"):
    store.suggest_name(account, {"area": f"{n:040x}", "lat": 47.2, "lon": 12.7, "near": "Kaprun", "name": "Maiskogel"}, ip)


def test_only_signed_in(world):  # noqa: F811
    api, _, _ = world
    assert api.call("GET", "/day/limits")[0] == 401


def test_a_new_account_has_used_nothing(world):  # noqa: F811
    api, store, clock = world
    out = limits(api, person(store)[1])
    assert [r["what"] for r in out["account"]] == ["days", "reports", "names"]
    assert rows(out["account"]) == {"days": (0, UPLOADS_PER_ACCOUNT), "reports": (0, REPORTS_PER_ACCOUNT), "names": (0, NAMES_PER_ACCOUNT)}
    assert rows(out["network"]) == {"days": (0, UPLOADS_PER_IP), "names": (0, NAMES_PER_IP)}
    assert 0 < out["resets"] - clock.now <= 86400 and out["resets"] % 86400 == 0  # midnight in UTC, as the counts


def test_it_counts_what_the_person_and_the_network_did(world):  # noqa: F811
    api, store, clock = world
    (a, token), (b, other) = person(store), person(store)
    api.call("POST", "/day/uploads", raw=b"<gpx/>", token=token, headers=IP)  # a file that fails counts too
    send(api, make_key(api, token), b"<gpx/>")  # the iPhone shortcut, from another address
    api.call("POST", "/day/uploads", raw=b"<gpx/>", token=other, headers=IP)
    store.report(a, "segment", "4711", "wrong_steepness", "7.7.7.7")
    name(store, a, 1)
    out = limits(api, token)
    assert rows(out["account"]) == {"days": (2, UPLOADS_PER_ACCOUNT), "reports": (1, REPORTS_PER_ACCOUNT), "names": (1, NAMES_PER_ACCOUNT)}
    assert rows(out["network"]) == {"days": (2, UPLOADS_PER_IP), "names": (1, NAMES_PER_IP)}
    assert rows(limits(api, token, {"X-Forwarded-For": "8.8.8.8"})["network"])["days"][0] == 0  # another network
    assert rows(limits(api, other)["account"])["days"][0] == 1
    clock.now += 86400
    assert {r["used"] for g in ("account", "network") for r in limits(api, token)[g]} == {0}


def test_a_full_bar_is_a_refusal(world, monkeypatch):  # noqa: F811
    api, store, _ = world
    monkeypatch.setattr("day.store.UPLOADS_PER_ACCOUNT", 2)
    account, token = person(store)
    for _ in range(2):
        assert api.call("POST", "/day/uploads", raw=b"<gpx/>", token=token, headers=IP)[0] == 400
    assert rows(limits(api, token)["account"])["days"] == (2, 2)
    assert api.call("POST", "/day/uploads", raw=b"<gpx/>", token=token, headers=IP)[0] == 429
    for n in range(NAMES_PER_ACCOUNT):
        name(store, account, n)
    assert rows(limits(api, token)["account"])["names"] == (NAMES_PER_ACCOUNT, NAMES_PER_ACCOUNT)
    with pytest.raises(StoreError):
        name(store, account, 99)


def test_staff_have_a_limit_only_with_the_shortcut_and_on_reports(world):  # noqa: F811
    api, store, _ = world
    with store._db:
        store._db.execute("insert into accounts(id, created) values('owner', '2026-01-01')")
    token = store.new_session("owner")
    api.call("POST", "/day/uploads", raw=b"<gpx/>", token=token, headers=IP)
    out = limits(api, token)
    assert [r["what"] for r in out["account"]] == ["days", "shortcut", "reports", "names"]
    assert rows(out["account"]) == {"days": (1, None), "shortcut": (1, UPLOADS_PER_ACCOUNT), "reports": (0, REPORTS_PER_ACCOUNT), "names": (0, None)}
    assert rows(out["network"]) == {"shortcut": (1, UPLOADS_PER_IP)}

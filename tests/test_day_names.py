"""Suggested names for ski areas without one: the store and the server's addresses."""
import json

import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from day.names import NAMES_PER_ACCOUNT, NAMES_PER_IP
from day.store import DayStore, StoreError
from tests.test_day_server import ec_k, env, rsa_k, signed_in  # noqa: F401 (fixtures)

IP = "1.1.1.1"


@pytest.fixture
def store(tmp_path):
    s = DayStore(str(tmp_path / "data"), b"s" * 32, {"owner1"}, editors={"editor1"})
    yield s
    s.close()


def idea(area="a1", name="Síkfőkút", **more):
    return {"area": area, "name": name, "lat": 47.9, "lon": 20.4, "near": "Eger, HU", **more}


def refused(fn, *a):
    with pytest.raises(StoreError) as e:
        fn(*a)
    return e.value.status, e.value.code


def test_approve_reaches_the_export_and_clears_the_place(store):
    a, b = store.create_account(IP), store.create_account(IP)
    store.suggest_name(a, idea(name="  Sikfo \n kut "), IP)
    store.suggest_name(b, idea(name="Other"), IP)
    first, second = store.admin_view()["names"]
    assert (first["name"], first["area"], first["near"]) == ("Sikfo kut", "a1", "Eger, HU")
    assert a not in json.dumps(store.admin_view())  # nobody is shown who suggested it
    store.approve_name("owner1", first["id"], "Síkfőkút")
    assert store.export_all()["names"] == [{"area": "a1", "name": "Síkfőkút", "lat": 47.9, "lon": 20.4}]
    assert store.names_view()["names"] == [] and store.names_view()["named"][0]["name"] == "Síkfőkút"
    assert refused(store.approve_name, "owner1", second["id"]) == (404, "not_found")
    assert refused(store.suggest_name, a, idea(), IP) == (409, "already_named")
    assert "Sikfo kut" not in json.dumps(store.log_entries()) and "Other" not in json.dumps(
        [r for r in store._db.execute("select before, after from log")])


def test_take_back_and_undo(store):
    a = store.create_account(IP)
    store.suggest_name(a, idea(), IP)
    store.approve_name("owner1", store.names_view()["names"][0]["id"])
    store.take_back_name("owner1", "a1")
    assert store.export_all()["names"] == []
    assert refused(store.take_back_name, "owner1", "a1") == (404, "not_found")
    entry = store.log_entries()["entries"][0]
    assert (entry["action"], entry["undoable"]) == ("unname", True)
    store.undo("owner1", entry["id"])
    assert store.export_all()["names"][0]["name"] == "Síkfőkút"


def test_reject_deletes_the_text(store):
    store.suggest_name(store.create_account(IP), idea(name="Rude words"), IP)
    store.reject_name("owner1", store.names_view()["names"][0]["id"])
    assert store.names_view() == {"names": [], "named": []}
    assert not [r for r in store._db.execute("select * from log") if "Rude" in repr(r)]
    assert store.log_entries()["entries"][0]["undoable"] is False


def test_a_second_suggestion_replaces_the_first(store):
    a = store.create_account(IP)
    store.suggest_name(a, idea(name="Hil"), IP)
    store.suggest_name(a, idea(name="Hill"), IP)
    assert [n["name"] for n in store.names_view()["names"]] == ["Hill"]


def test_daily_limits(store):
    a = store.create_account(IP)
    for i in range(NAMES_PER_ACCOUNT):
        store.suggest_name(a, idea(f"a{i}"), IP)
    assert refused(store.suggest_name, a, idea("x"), "2.2.2.2") == (429, "name_limit")
    for i in range(NAMES_PER_IP - NAMES_PER_ACCOUNT):
        store.suggest_name(store.create_account(IP), idea(f"b{i}"), IP)
    b = store.create_account("2.2.2.2")
    assert refused(store.suggest_name, b, idea("x"), IP) == (429, "name_limit")
    store.suggest_name(b, idea("x"), "2.2.2.2")
    for i in range(NAMES_PER_IP + 1):  # owners and editors have no limit
        store.suggest_name("editor1", idea(f"e{i}"), IP)


def test_at_most_so_many_wait(store, monkeypatch):
    monkeypatch.setattr("day.names.NAMES_WAITING", 1)
    a, b = store.create_account(IP), store.create_account(IP)
    store.suggest_name(a, idea(name="Hil"), IP)
    store.suggest_name(a, idea(name="Hill"), IP)  # in place of their own
    assert refused(store.suggest_name, b, idea(), IP) == (503, "names_full")


@pytest.mark.parametrize("bad, code", [
    ({"name": "x"}, "bad_name"), ({"name": "x" * 81}, "bad_name"), ({"name": "12 34"}, "bad_name"),
    ({"name": 5}, "bad_name"), ({"name": "abc\u202edef"}, "bad_name"), ({"name": "a\x00b"}, "bad_name"),
    ({"area": "../x"}, "bad_place"), ({"area": None}, "bad_place"), ({"lat": 91}, "bad_place"),
    ({"lon": float("nan")}, "bad_place"), ({"lat": True}, "bad_place"), ({"near": ""}, "bad_place")])
def test_bad_input(store, bad, code):
    assert refused(store.suggest_name, store.create_account(IP), idea(**bad), IP) == (400, code)
    assert store.names_view()["names"] == []


def test_a_suggestion_goes_with_its_account_and_a_name_stays(store):
    a, b = store.create_account(IP), store.create_account(IP)
    store.suggest_name(a, idea("a1"), IP)
    store.suggest_name(a, idea("a2"), IP)
    store.approve_name("owner1", store.names_view()["names"][0]["id"])
    store.suggest_name(b, idea("a2", "Mine"), IP)
    store.suggest_name(b, idea("a3"), IP)
    store.merge_accounts(a, b)
    assert [(n["area"], n["name"]) for n in store.names_view()["names"]] == [("a2", "Síkfőkút"), ("a3", "Síkfőkút")]
    store.delete_account(a)
    assert store.names_view()["names"] == [] and len(store.names_view()["named"]) == 1


def test_over_http(env, ec_k):  # noqa: F811
    api, store, server = env
    told = []
    server.notify_new = told.append
    owner, visitor = signed_in(api, ec_k, b"one"), signed_in(api, ec.generate_private_key(ec.SECP256R1()), b"two")
    store._owners.add(store.account_for_token(owner))
    assert api.call("POST", "/day/names", idea())[0] == 401
    assert api.call("POST", "/day/names", idea(), visitor)[0] == 204 and told == ["name"]
    wait = api.call("GET", "/day/admin", token=owner)[1]["names"]
    body = {"id": wait[0]["id"], "action": "approve"}
    assert api.call("POST", "/day/admin/names", body, visitor)[0] == 403
    assert api.call("POST", "/day/admin/names", {"action": "x"}, owner)[:2] == (400, {"error": "bad_action"})
    assert api.call("POST", "/day/admin/names", {**body, "name": ""}, owner)[:2] == (400, {"error": "bad_name"})
    assert api.call("POST", "/day/admin/names", body, owner)[0] == 204
    assert api.call("GET", "/day/admin", token=owner)[1]["named"][0]["area"] == "a1"
    assert api.call("POST", "/day/admin/names", {"area": "a1", "action": "take_back"}, owner)[0] == 204
    assert api.call("POST", "/day/admin/names", body, owner)[0] == 404

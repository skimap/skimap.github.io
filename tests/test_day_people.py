"""The name a person may give their account: who sees it, and that it goes with the account."""
import json
import sqlite3

import pytest

from day.people import PERSON_MAX, clean_person
from day.store import DayStore, StoreError
from live.server import _plain
from tests.test_day_server import ec_k, env, rsa_k, signed_in  # noqa: F401 (fixtures)
from tests.test_day_store import SECRET, fresh, result

IP = "1.1.1.1"
FAMILY = "👨\u200d👩\u200d👧"


@pytest.fixture
def store(tmp_path):
    s = DayStore(str(tmp_path / "data"), SECRET, {"owner1"}, editors={"editor1"}, resorts=[("Testberg", 47.5, 12.0)])
    yield s
    s.close()


def person_with_day(store, name=None):
    account = store.create_account(IP)
    if name:
        store.set_person_name(account, name)
    return account, store.add_upload(account, IP, fresh(), result(2))["id"]


def row(store, upload):
    return store.track_row("day-" + upload)


@pytest.mark.parametrize("given, kept", [
    ("  Kovács \n Anna ", "Kovács Anna"), (FAMILY, FAMILY), ("x" * PERSON_MAX, "x" * PERSON_MAX),
    ("", None), ("   ", None), (None, None)])
def test_a_name_is_tidied_and_an_empty_one_clears(given, kept):
    assert clean_person(given) == kept
    assert kept is None or _plain(kept)  # every saved name is taken by a group too


@pytest.mark.parametrize("given", ["x" * (PERSON_MAX + 1), 5, ["Anna"], "An\u202ena", "An\x00na", "\u200d", "\ud800", "x" * 10**6])
def test_a_wrong_name_is_refused(given):
    with pytest.raises(StoreError) as e:
        clean_person(given)
    assert (e.value.status, e.value.code) == (400, "bad_name")


def test_a_day_says_whose_it_is_and_follows_a_change(store):
    account, day = person_with_day(store)
    assert row(store, day)["person"] == {"id": account[-6:], "name": None}
    store.set_person_name(account, "Anna")
    assert row(store, day)["person"] == {"id": account[-6:], "name": "Anna"}
    assert store.studio_resort(row(store, day)["resort"])["tracks"][0]["person"]["name"] == "Anna"
    store.track_action("owner1", "day-" + day, "bin", {})
    assert store.bin_list()[0]["person"]["name"] == "Anna"
    store.set_person_name(account, "")
    assert row(store, day)["person"]["name"] is None


def test_reports_say_whose_day_it_is_and_not_who_reported(store):
    _, day = person_with_day(store, "Anna")
    other, _ = person_with_day(store, "Béla")
    store.report(other, "track", "day-" + day, "gps_error")
    store.report(other, "descent", day + "-0", "gps_error")
    store.report(other, "segment", "seg1", "other")
    found = {r["kind"]: r["person"] for r in store.staff_reports()}
    assert found["track"]["name"] == found["descent"]["name"] == "Anna" and found["segment"] is None
    assert "Béla" not in json.dumps(store.staff_reports(), ensure_ascii=False)


def test_the_log_names_who_and_whose(store):
    editor = store.create_account(IP)
    store._editors.add(editor)
    store.set_person_name(editor, "Szerkesztő Éva")
    account, day = person_with_day(store, "Anna")
    store.track_action(editor, "day-" + day, "accept", {})
    entry = store.log_entries()["entries"][0]
    assert (entry["who"], entry["name"], entry["person"]) == (
        editor[-6:], "Szerkesztő Éva", {"id": account[-6:], "name": "Anna"})
    store.delete_account(account)
    entry = store.log_entries()["entries"][0]
    assert entry["person"] is None and entry["name"] == "Szerkesztő Éva"
    assert "Anna" not in json.dumps(store.log_entries())


def test_no_whole_account_id_and_nothing_for_the_map_build(store):
    account, day = person_with_day(store, "Anna")
    store.track_action("owner1", "day-" + day, "accept", {})
    store.report(store.create_account(IP), "track", "day-" + day, "gps_error")
    staff = json.dumps([store.studio_resort(row(store, day)["resort"]), store.admin_view(), store.log_entries()])
    assert account not in staff and account[-6:] in staff
    public = json.dumps([store.export_all(), store.hidden_files()])
    assert "Anna" not in public and account[-6:] not in public


@pytest.mark.parametrize("kept, gone, left", [("Anna", "Béla", "Anna"), (None, "Béla", "Béla"), ("Anna", None, "Anna")])
def test_joined_accounts_keep_one_name(store, kept, gone, left):
    a, b = store.create_account(IP), store.create_account(IP)
    store.set_person_name(a, kept)
    store.set_person_name(b, gone)
    store.merge_accounts(a, b)
    assert store.person_name(a) == left


def test_a_database_from_before_gets_the_column(tmp_path):
    path = str(tmp_path / "data")
    s = DayStore(path, SECRET, set())
    account = s.create_account(IP)
    file = s._db.execute("pragma database_list").fetchone()[2]
    s.close()
    with sqlite3.connect(file) as db:
        db.execute("alter table accounts drop column name")
    s = DayStore(path, SECRET, set())
    assert s.person_name(account) is None and s.set_person_name(account, "Anna") == "Anna"
    s.close()


def test_over_http(env, ec_k):  # noqa: F811
    api, store, _ = env
    token = signed_in(api, ec_k, b"one")
    assert api.call("GET", "/day/me", token=token)[1]["name"] is None
    assert api.call("POST", "/day/me", {"name": " Anna "}, token)[:2] == (200, {"name": "Anna"})
    assert api.call("GET", "/day/me", token=token)[1]["name"] == "Anna"
    assert api.call("POST", "/day/me", {"name": "x" * 25}, token)[:2] == (400, {"error": "bad_name"})
    assert api.call("POST", "/day/me", {}, token)[:2] == (400, {"error": "bad_request"})
    assert api.call("GET", "/day/me", token=token)[1]["name"] == "Anna"
    assert api.call("POST", "/day/me", {"name": None}, token)[:2] == (200, {"name": None})
    assert api.call("POST", "/day/me", {"name": "Anna"})[0] == 401

"""The name a person may give their account. Their group sees it (the app fills it in there), and so do the owners and
editors, on the person's ski days and in the list of changes.

A mixin of DayStore. The name is only in `accounts`, so it goes with the account and a change shows everywhere at once.
Staff answers carry the last six characters of the account id beside it, never the whole id; the export has neither.
"""
import re
import unicodedata

from .errors import StoreError

PERSON_MAX = 24  # NAME_MAX of live/server.py: a saved name has to be one that a group takes
# as there: format characters that names in some scripts and emoji are made with
JOINERS = {"\u200c", "\u200d", *map(chr, range(0xE0020, 0xE0080))}


def clean_person(value):
    """The name with single spaces, None for an empty one, or 400 bad_name."""
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > 20 * PERSON_MAX:
        raise StoreError(400, "bad_name")
    name = re.sub(r"\s+", " ", value).strip()
    if not name:
        return None
    if (len(name) > PERSON_MAX or all(c in JOINERS for c in name)
            or any(c not in JOINERS and unicodedata.category(c) in ("Cc", "Cf", "Cs") for c in name)):
        raise StoreError(400, "bad_name")
    return name


def as_person(account, name):
    """What the staff see of the account behind a ski day; None when there is none."""
    return {"id": account[-6:], "name": name} if account else None


class PeopleMixin:
    def person_name(self, account):
        with self._lock:
            row = self._db.execute("select name from accounts where id=?", (account,)).fetchone()
            return row[0] if row else None

    def set_person_name(self, account, value):
        """-> the name as it is kept"""
        name = clean_person(value)
        with self._lock, self._db:
            self._db.execute("update accounts set name=? where id=?", (name, account))
        return name

    def _person_of(self, kind, target):
        """Whose ski day a `track` or `descent` target is; None for an archive file, anything else, or a day that is gone."""
        if kind == "descent":
            upload = "(select upload from parts where id=?)"
        elif kind == "track" and target.startswith("day-"):
            upload, target = "?", target[4:]
        else:
            return None
        row = self._db.execute("select u.account, a.name from uploads u left join accounts a on a.id=u.account "
                               f"where u.id={upload}", (target,)).fetchone()
        return as_person(*row) if row else None

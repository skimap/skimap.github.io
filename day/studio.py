"""The studio's base: the action log, Undo and the staff view of reports.

A mixin of DayStore: it uses the store's lock, connection and clock. Every logged change goes
through `_act`, which records the fields it touched before and after, so Undo can put exactly
those back (and refuses when something changed them since).
"""
import json
from typing import Callable

from .errors import StoreError

NOT_UNDOABLE = ("undo", "rebuild", "empty_bin", "import")
LOG_PAGE = 50


def _dump(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


class StudioMixin:
    # fields: kind -> self._read_<kind>(target, keys) / self._write_<kind>(target, fields)
    def _fields_read(self, kind: str, target: str, keys: tuple[str, ...]) -> dict | None:
        return getattr(self, "_read_" + kind)(target, keys)

    def _fields_write(self, kind: str, target: str, fields: dict) -> None:
        getattr(self, "_write_" + kind)(target, fields)

    def _read_segment(self, target, keys):
        if not self._db.execute("select 1 from reports where kind='segment' and target=?", (target,)).fetchone():
            return None
        out = {}
        for k in keys:
            if k == "open":
                out[k] = bool(self._db.execute(
                    "select 1 from reports where kind='segment' and target=? and resolved=0",
                    (target,)).fetchone())
        return out

    def _write_segment(self, target, fields):
        if "open" in fields:
            self._db.execute("update reports set resolved=? where kind='segment' and target=?",
                             (0 if fields["open"] else 1, target))

    def _insert_log(self, account, role, action, kind, target, before, after, note=False) -> int:
        cur = self._db.execute(
            "insert into log(at, account, role, action, kind, target, before, after, note) values(?,?,?,?,?,?,?,?,?)",
            (self._now(), account, role, action, kind, target,
             None if before is None else _dump(before), None if after is None else _dump(after), int(note)))
        return cur.lastrowid

    def _act(self, account: str, action: str, kind: str, target: str, keys: tuple[str, ...],
             apply: Callable[[], None]) -> int:
        """Run `apply` and log it, in one transaction. Call with the lock held."""
        with self._db:
            before = self._fields_read(kind, target, keys)
            if before is None:
                raise StoreError(404, "not_found")
            apply()
            after = self._fields_read(kind, target, keys)
            return self._insert_log(account, self.role_of(account) or "owner", action, kind, target,
                                    before, after)

    def log_note(self, account, action, kind, target, before=None, after=None, role=None) -> int:
        """A log row that cannot be undone (rebuild, empty bin, import, priority)."""
        with self._lock, self._db:
            return self._insert_log(account, role or self.role_of(account) or "owner", action, kind,
                                    target, before, after, note=True)

    def _undoable(self, action, kind, before, after, note=False) -> bool:
        """Only rows `_act` wrote: a dict of fields before and after, for a kind that has a reader.
        A `log_note` row (marked in the `note` column) never is, whatever its kind or values."""
        return (not note and action not in NOT_UNDOABLE and isinstance(before, dict) and isinstance(after, dict)
                and (kind == "tracks" or (hasattr(self, "_read_" + kind) and hasattr(self, "_write_" + kind))))

    def log_entries(self, before: int | None = None, limit: int = LOG_PAGE) -> dict:
        with self._lock:
            sql = ("select id, at, account, role, action, kind, target, before, after, undone, note from log "
                   + ("where id < ? " if before is not None else "") + "order by id desc limit ?")
            args = ((before,) if before is not None else ()) + (limit + 1,)
            rows = self._db.execute(sql, args).fetchall()
            names = {account: self.person_name(account) for account in {r[2] for r in rows}}
            people = {r[0]: self._person_of(r[5], r[6]) for r in rows if r[5] != "tracks"}
            read = [(*r[:7], json.loads(r[7]) if r[7] else None, json.loads(r[8]) if r[8] else None, *r[9:])
                    for r in rows[:limit]]
            alone = {r[0]: next(iter(r[7])) for r in read if r[5] == "tracks" and r[7] and len(r[7]) == 1}
            people |= {i: self._person_of("track", t) for i, t in alone.items()}
        entries = []
        for i, at, account, role, action, kind, target, b, a, undone, note in read:
            entries.append({"id": i, "at": at, "role": role, "who": account[-6:],
                            "name": names[account], "person": people.get(i), "action": action,
                            "kind": kind, "target": alone.get(i, target),
                            "files": len(b) if kind == "tracks" and b else None,  # a batch: how many
                            "undone": bool(undone),
                            "undoable": self._undoable(action, kind, b, a, note)})
        return {"entries": entries, "more": len(rows) > limit}

    def undo(self, account: str, entry_id: int) -> None:
        """Put back what a log row changed. An owner can undo anyone's, an editor only their own."""
        with self._lock:
            if self.role_of(account) == "editor" and self._db.execute(
                    "select 1 from log where id=? and account!=?", (entry_id, account)).fetchone():
                raise StoreError(403, "forbidden")
            row = self._db.execute("select action, kind, target, before, after, undone, note from log where id=?",
                                   (entry_id,)).fetchone()
            if not row:
                raise StoreError(404, "not_found")
            action, kind, target, b, a, undone, note = row
            b, a = (json.loads(b) if b else None), (json.loads(a) if a else None)
            if not self._undoable(action, kind, b, a, note):
                raise StoreError(400, "not_undoable")
            if undone:
                raise StoreError(409, "already_undone")
            if kind == "tracks":
                return self._undo_batch(account, entry_id, b, a)
            keys = tuple(a)
            current = self._fields_read(kind, target, keys)
            if current is None:
                raise StoreError(409, "gone")
            if current != a or ("edits" in a and self._put_back_since(entry_id, target)):
                raise StoreError(409, "changed_since")

            def put_back():
                self._fields_write(kind, target, b)
                self._db.execute("update log set undone=1 where id=?", (entry_id,))
            self._act(account, "undo", kind, target, keys, put_back)

    def _put_back_since(self, entry_id, target) -> bool:
        """A removed part was put back after this row: its edits count over points that are others now. Lock held."""
        return self._db.execute("select 1 from log where id>? and action='put_back' and target=? and undone=0",
                                (entry_id, target)).fetchone() is not None

    def _undo_batch(self, account, entry_id, before, after):
        """Undo of a batch row (`before`/`after`: track id -> fields): every track goes back, or none does
        (409 gone / changed_since when any track no longer holds what the batch left). Lock held."""
        for track_id, fields in after.items():
            current = self._read_track(track_id, tuple(fields))
            if current is None:
                raise StoreError(409, "gone")
            if current != fields:
                raise StoreError(409, "changed_since")
        with self._db:
            for track_id, fields in before.items():
                self._write_track(track_id, fields)
            self._db.execute("update log set undone=1 where id=?", (entry_id,))
            self._insert_log(account, self.role_of(account) or "owner", "undo", "tracks", "", after, before)

    # staff view
    def staff_reports(self) -> list:
        with self._lock:
            return self._report_items()

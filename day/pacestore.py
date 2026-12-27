"""The part of the store behind a person's own speeds (day/pace.py): what each day says, the switch, and "not my skiing"."""
import json

from .errors import StoreError
from .pace import DAYS_NEEDED, profile

# The days that count: the person's own skiing, not in the bin, of an account that did not switch this off.
COUNTS = ("from uploads u join accounts a on a.id=u.account left join tracks t on t.id='day-'||u.id "
          "where a.pace_off=0 and u.not_mine=0 and coalesce(t.state,'map')!='bin'")


class PaceMixin:
    def pace_waits(self):
        """Is there a day that was not compared yet?"""
        with self._lock:
            return self._db.execute(f"select 1 {COUNTS} and u.pace is null limit 1").fetchone() is not None

    def pace_due(self, key):
        """The uploads to compare with the shared speeds `key`: the new ones first."""
        with self._lock:
            return [r[0] for r in self._db.execute(
                f"select u.id {COUNTS} and (u.pace is null or u.pace_key is not ?) order by u.pace is not null, u.rowid",
                (key,))]

    def _pace_texts(self, upload_id):
        return [r[0] for r in self._db.execute("select points from parts where upload=? order by n", (upload_id,))]

    def pace_points(self, upload_id):
        """(the stored texts, the runs as points) of one upload; the texts go back to set_pace."""
        with self._lock:
            texts = self._pace_texts(upload_id)
        return texts, [json.loads(t) for t in texts]

    def set_pace(self, upload_id, texts, key, sums):
        """Keep what a day says, unless the day, its mark or the switch changed meanwhile."""
        with self._lock, self._db:
            if self._pace_texts(upload_id) == texts:
                self._db.execute(f"update uploads set pace=?, pace_key=? where id=? and id in (select u.id {COUNTS})",
                                 (json.dumps(sums, separators=(",", ":")), key, upload_id))

    def _drop_pace_when_off(self, account):
        self._db.execute("update uploads set pace=null, pace_key=null where account=? "
                         "and (select pace_off from accounts where id=?)=1", (account, account))

    def speed_of(self, account):
        """What the app shows and uses: {"on", "days", "needed", "waiting", "factors", "kmh"}. Two recordings of one
        date are one day."""
        with self._lock:
            (off,) = self._db.execute("select pace_off from accounts where id=?", (account,)).fetchone()
            rows = self._db.execute(f"select u.id, u.date, u.pace {COUNTS} and u.account=?", (account,)).fetchall()
        days = {}
        for uid, date, pace in rows:
            if pace:
                for total, more in zip(days.setdefault(date or uid, [[0, 0, 0] for _ in range(4)]), json.loads(pace)):
                    for i in range(3):
                        total[i] += more[i]
        return {"on": not off, "needed": DAYS_NEEDED, "waiting": any(p is None for _, _, p in rows),
                **profile(list(days.values()))}

    def set_speed_on(self, account, on):
        """Off: what was worked out is deleted, and nothing new is."""
        with self._lock, self._db:
            self._db.execute("update accounts set pace_off=? where id=?", (0 if on else 1, account))
            self._drop_pace_when_off(account)

    def set_mine(self, upload_id, account, mine):
        """Somebody else's recording in the person's list does not count for their speed."""
        with self._lock, self._db:
            row = self._db.execute("select account from uploads where id=?", (upload_id,)).fetchone()
            if not row:
                raise StoreError(404, "not_found")
            if row[0] != account:
                raise StoreError(403, "forbidden")
            self._db.execute("update uploads set not_mine=?, pace=null, pace_key=null where id=?",
                             (0 if mine else 1, upload_id))

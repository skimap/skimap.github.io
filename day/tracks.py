"""Track state as the studio reads and writes it (for the action log and Undo).

A mixin of DayStore. Targets: "day-<upload id>" (a visitor's track, with its parts) or an archive
track's name. A reader returns None when the target no longer exists.
"""


class TracksMixin:
    def _read_track(self, target, keys):
        db = self._db
        visitor = target.startswith("day-")
        if visitor:
            upload = target[4:]
            if not db.execute("select 1 from uploads where id=?", (upload,)).fetchone():
                return None
        elif not (db.execute("select 1 from reports where kind='track' and target=?", (target,)).fetchone()
                  or db.execute("select 1 from hidden_tracks where name=?", (target,)).fetchone()):
            return None
        out = {}
        for k in keys:
            if k == "parts" and visitor:
                out[k] = [[r[0], r[1]] for r in db.execute(
                    "select hidden, official from parts where upload=? order by n", (upload,))]
            elif k == "hidden" and not visitor:
                out[k] = bool(db.execute("select 1 from hidden_tracks where name=?", (target,)).fetchone())
            elif k == "open":
                out[k] = self._open_targets(target)
        return out

    def _open_targets(self, target):
        db = self._db
        found = []
        if db.execute("select 1 from reports where kind='track' and target=? and resolved=0",
                      (target,)).fetchone():
            found.append("track:" + target)
        if target.startswith("day-"):
            for (pid,) in db.execute(
                    "select distinct r.target from reports r join parts p on p.id=r.target "
                    "where r.kind='descent' and r.resolved=0 and p.upload=?", (target[4:],)):
                found.append("descent:" + pid)
        return sorted(found)

    def _write_track(self, target, fields):
        db = self._db
        visitor = target.startswith("day-")
        if "parts" in fields and visitor:
            for n, (hidden, official) in enumerate(fields["parts"]):
                db.execute("update parts set hidden=?, official=? where upload=? and n=?",
                           (hidden, official, target[4:], n))
        if "hidden" in fields and not visitor:
            if fields["hidden"]:
                db.execute("insert or ignore into hidden_tracks(name) values(?)", (target,))
            else:
                db.execute("delete from hidden_tracks where name=?", (target,))
        if "open" in fields:
            listed = set(fields["open"])
            db.execute("update reports set resolved=? where kind='track' and target=?",
                       (0 if "track:" + target in listed else 1, target))
            if visitor:
                for (pid,) in db.execute("select id from parts where upload=?", (target[4:],)).fetchall():
                    db.execute("update reports set resolved=? where kind='descent' and target=?",
                               (0 if "descent:" + pid in listed else 1, pid))

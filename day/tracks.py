"""The one track model: a row in `tracks` per visitor day ("day-<upload id>") or archive file,
the bin, and what the studio reads and writes of them (for the action log and Undo).

A mixin of DayStore. A reader returns None when the target no longer exists. An archive
track's id is its file name stem ("Mátra 5"): reports, `hidden_tracks` and the build use that id;
`orig` only names the stored original.
"""
import gzip
import hashlib
import json
import math
import os
import re
import secrets
import sys
import zlib
from datetime import datetime, timedelta, timezone

from .consts import SAFE_ORIG, clean_text as _text
from .edits import EditError, apply_edits, normalize_edits, pieces_to_gpx
from .errors import StoreError
from .gpx import GpxError, parse_points
from .people import as_person
from .removed import much_lost, with_span, MAX_RESTORED
from .resorts import RESORT_KM, bbox_of, guess_resort

STATES = ("map", "unsorted", "bin")
ACTIONS = ("accept", "bin", "restore", "meta", "edits", "put_back")
BATCH_ACTIONS = ("accept", "bin", "hide", "official", "unofficial")
BATCH_MAX = 500
JUMP_MS = 55.0  # a step faster than this is a jump (nobody skis it)
FAST_MS = 25.0  # a 95th-percentile speed over this is a road or a car
OUTSIDE_SHARE = 0.2
OUTSIDE_KM = 2.0
M_DEG = 111_195.0  # metres per degree of latitude
META_DAY = ("resort",)
META_ARCHIVE = ("resort", "skier", "date")
FIELD_COLS = ("state", "was", "checked", "official", "resort", "skier", "date", "edits")
FLAG_COLS = ("checked", "official")
DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
DATE_MIN = datetime(1990, 1, 1, tzinfo=timezone.utc)
# A skier's day has its date in `uploads`. Only the staff routes give these rows out.
ROW_SQL = (
    "select t.id, t.source, t.path, t.resort, t.skier, "
    "case when t.source='day' then (select u.date from uploads u where u.id=t.orig) else t.date end, "
    "t.state, t.checked, t.edits, t.points, "
    "t.bbox, t.added, t.changed, "
    "case when t.source='day' then (select count(*) from parts p where p.upload=t.orig) else 0 end, "
    "case when t.source='day' then coalesce((select max(p.official) from parts p where p.upload=t.orig), 0) "
    "else t.checked end, "
    "case when t.source='day' then coalesce((select min(p.hidden) from parts p where p.upload=t.orig), 0) "
    "else exists(select 1 from hidden_tracks h where h.name=t.id) end, t.official, o.account, a.name, "
    "o.restored, o.cleaned "
    "from tracks t left join uploads o on t.source='day' and o.id=t.orig left join accounts a on a.id=o.account ")


def date_from_name(name):
    """YYYY-MM-DD from the first eight digits of a file name (2020_01_02_10_22_16.gpx), as the renderer does
    for a track without times; None when they are not a date from 1990 on."""
    digits = "".join(c for c in name if c in "0123456789")[:8]
    try:
        d = datetime.strptime(digits, "%Y%m%d").replace(tzinfo=timezone.utc)
    except ValueError:
        return None
    return d.strftime("%Y-%m-%d") if d >= DATE_MIN else None


def unique_name(stem, taken):
    """An archive track id from a file name stem: control characters and slashes become "_", at most 100
    characters, a leading "day-" (any case, reserved for visitor days) gets the prefix "archive ", then
    " (2)", " (3)"... until it is not in `taken`. Always matches TRACK_TARGET."""
    name = re.sub(r"[\x00-\x1f\x7f/\\]", "_", stem)[:100] or "track"
    if name[:4].lower() == "day-":
        name = "archive " + name
    out, n = name, 1
    while out in taken:
        n += 1
        out = f"{name} ({n})"
    return out


def track_km(pieces):
    """The length of a track's pieces in km, straight lines between points (no jump to the next piece)."""
    metres = 0.0
    for piece in pieces:
        for a, b in zip(piece, piece[1:]):
            dy = (b[0] - a[0]) * M_DEG
            dx = (b[1] - a[1]) * M_DEG * math.cos(math.radians((a[0] + b[0]) / 2))
            metres += math.hypot(dx, dy)
    return round(metres / 1000, 3)


def track_warnings(pieces, centre=None):
    """["jump", "fast", "outside"] (those that hold) for a track's pieces of (lat, lon, ele, t).
    jump: a step faster than JUMP_MS. fast: the 95th-percentile step speed (jumps left out) over FAST_MS.
    outside: over OUTSIDE_SHARE of the points more than OUTSIDE_KM beyond the 5 km box round the resort
    `centre` (lat, lon); a track with no resort is never outside."""
    speeds = []
    for piece in pieces:
        for a, b in zip(piece, piece[1:]):
            dt = (b[3] - a[3]) if a[3] is not None and b[3] is not None else 0
            if dt <= 0:
                continue
            dy = (b[0] - a[0]) * M_DEG
            dx = (b[1] - a[1]) * M_DEG * math.cos(math.radians((a[0] + b[0]) / 2))
            speeds.append(math.hypot(dx, dy) / dt)
    out = []
    if any(v > JUMP_MS for v in speeds):
        out.append("jump")
    walked = sorted(v for v in speeds if v <= JUMP_MS)
    if walked and walked[min(len(walked) - 1, math.ceil(0.95 * len(walked)) - 1)] > FAST_MS:
        out.append("fast")
    points = [p for piece in pieces for p in piece]
    if centre and points:
        reach = (RESORT_KM + OUTSIDE_KM) * 1000
        lat0, lon0 = centre
        lat_m = reach / M_DEG
        lon_m = reach / (M_DEG * max(0.01, math.cos(math.radians(lat0))))
        far = sum(1 for p in points if abs(p[0] - lat0) > lat_m or abs(p[1] - lon0) > lon_m)
        if far > OUTSIDE_SHARE * len(points):
            out.append("outside")
    return out


class TracksMixin:
    # -- the track row --

    def _core(self, track_id):
        """(source, orig, state, was) of a track, or None."""
        return self._db.execute("select source, orig, state, was from tracks where id=?",
                                (track_id,)).fetchone() if isinstance(track_id, str) else None

    def _track_id_of(self, kind, target):
        """The id of the track a track/descent report is about, or None when it has no row."""
        if kind == "descent":
            row = self._db.execute("select upload from parts where id=?", (target,)).fetchone()
            target = "day-" + row[0] if row else None
        if target is None:
            return None
        return target if self._core(target) else None

    # -- reading and writing fields (for _act and Undo) --

    def _read_track(self, target, keys):
        db = self._db
        visitor = target.startswith("day-")
        core = self._core(target)
        if visitor:
            upload = target[4:]
            if not db.execute("select 1 from uploads where id=?", (upload,)).fetchone():
                return None
        name = target
        if core is None and not visitor and not (
                db.execute("select 1 from reports where kind='track' and target=?", (target,)).fetchone()
                or db.execute("select 1 from hidden_tracks where name=?", (target,)).fetchone()):
            return None
        out = {}
        for k in keys:
            if k == "parts" and visitor:
                out[k] = [[r[0], r[1]] for r in db.execute(
                    "select hidden, official from parts where upload=? order by n", (upload,))]
            elif k == "restored" and visitor:
                (out[k],) = db.execute("select restored from uploads where id=?", (upload,)).fetchone()
            elif k == "hidden" and not visitor:
                out[k] = bool(db.execute("select 1 from hidden_tracks where name=?", (name,)).fetchone())
            elif k == "open":
                out[k] = self._open_targets(name)
            elif k in FIELD_COLS and core is not None:
                (v,) = db.execute(f"select {k} from tracks where id=?", (target,)).fetchone()
                out[k] = bool(v) if k in FLAG_COLS else v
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
        name = target
        if "restored" in fields and visitor:  # first: the flags and edits below are about the runs this brings back
            self._rebuild(target[4:], json.loads(fields["restored"]) if fields["restored"] else [])
        if "parts" in fields and visitor:
            for n, (hidden, official) in enumerate(fields["parts"]):
                db.execute("update parts set hidden=?, official=? where upload=? and n=?",
                           (hidden, official, target[4:], n))
        if "hidden" in fields and not visitor:
            if fields["hidden"]:
                db.execute("insert or ignore into hidden_tracks(name) values(?)", (name,))
            else:
                db.execute("delete from hidden_tracks where name=?", (name,))
        cols = [k for k in FIELD_COLS if k in fields]
        if cols:
            db.execute("update tracks set " + ", ".join(f"{k}=?" for k in cols) + " where id=?",
                       [int(fields[k]) if k in FLAG_COLS else fields[k] for k in cols] + [target])
        if "parts" in fields or "checked" in fields:  # an approval taken back takes the Official mark with it
            db.execute("update tracks set official=0 where id=? and official=1 and not case when source='day' "
                       "then exists(select 1 from parts p where p.upload=orig and p.official=1) else checked end",
                       (target,))
        if "resort" in cols or "edits" in cols:  # warnings follow the resort and the edited points
            db.execute("update tracks set warn=null where id=?", (target,))
        if "open" in fields:
            listed = set(fields["open"])
            db.execute("update reports set resolved=? where kind='track' and target=?",
                       (0 if "track:" + name in listed else 1, name))
            if visitor:
                for (pid,) in db.execute("select id from parts where upload=?", (target[4:],)).fetchall():
                    db.execute("update reports set resolved=? where kind='descent' and target=?",
                               (0 if "descent:" + pid in listed else 1, pid))
        if (cols or "parts" in fields) and self._core(target):
            db.execute("update tracks set changed=? where id=?", (self._now(), target))

    # -- rows --

    def _row_of(self, r):
        (tid, source, path, resort, skier, date, state, _checked, edits, points, bbox, added, changed,
         parts, checked, hidden, official, account, name, restored, cleaned) = r
        numbers = json.loads(cleaned) if cleaned else None
        return {"id": tid, "source": source, "label": path if source == "archive" else None,
                "resort": resort, "skier": skier, "date": date, "state": state, "checked": bool(checked),
                "official": bool(official),
                "edits": json.loads(edits) if edits else None, "points": points, "parts": parts,
                "hidden": bool(hidden), "added": added, "changed": changed,
                "bbox": json.loads(bbox) if bbox else None,
                "person": as_person(account, name),
                "restored": bool(restored),  # an editor put a removed part back
                "recorded": numbers[0] if numbers else None,  # metres, lifts included
                "warnings": ["cleaned"] if much_lost(numbers) else []}

    def track_row(self, track_id):
        with self._lock:
            r = self._db.execute(ROW_SQL + "where t.id=?", (track_id,)).fetchone() \
                if isinstance(track_id, str) else None
            if r is None:
                raise StoreError(404, "not_found")
            return self._row_of(r)

    def _day_parts(self, upload_id):
        """The stored parts of an upload in order: [(hidden, points)]."""
        return [(r[0], json.loads(r[1])) for r in self._db.execute(
            "select hidden, points from parts where upload=? order by n", (upload_id,))]

    def track_points(self, track_id):
        """{"pieces": [[ [lat, lon, ele|None, t|None], ... ], ...], "editable": bool}: the stored pieces an
        edit's indices count over (hidden parts included). An archive track is read from its original with
        the lenient reader (indices are places in the file); no readable point or no original: not editable."""
        with self._lock:
            core = self._core(track_id)
            if core is None:
                raise StoreError(404, "not_found")
            if core[0] == "day":
                return {"pieces": [pts for _, pts in self._day_parts(core[1])], "editable": True}
            orig = core[1]
        try:
            pieces = [[list(p) for p in seg] for seg in self._archive_segments(orig)]
        except (OSError, EOFError, zlib.error, GpxError):
            return {"pieces": [], "editable": False}
        return {"pieces": pieces, "editable": True}

    def _archive_gz(self, orig, edits):
        """The gzip bytes the export carries for an archive original: as stored, or the edited pieces."""
        if not SAFE_ORIG.fullmatch(orig):
            raise OSError("unsafe original name")
        with open(self._original_path(orig), "rb") as f:
            stored = f.read()
        if not edits:
            return stored
        pieces = apply_edits(self._parse_archive(stored), edits)
        return gzip.compress(pieces_to_gpx([pts for _, pts in pieces]), mtime=0)

    def _parse_archive(self, stored_gz):
        return parse_points(gzip.decompress(stored_gz))

    def _archive_segments(self, orig):
        if not SAFE_ORIG.fullmatch(orig):
            raise OSError("unsafe original name")
        with open(self._original_path(orig), "rb") as f:
            return self._parse_archive(f.read())

    def add_archive_track(self, original, path, on_map):
        """Store one archive GPX file: its gzipped original and a `tracks` row. -> {"status": "added" |
        "duplicate", "id", "readable"}. A byte-identical file is a duplicate, except inside raw/all, where
        only the same path with the same bytes is (every raw/all file is drawn, even an identical pair).
        The lenient reader gives the points, bbox, resort and the stored count; the date comes from the
        file name, else the first point's time. Nothing readable: those stay NULL."""
        sha = hashlib.sha256(original).hexdigest()
        in_all = re.fullmatch(r"raw/all/[^/]+", path) is not None

        def known():
            if in_all:
                return self._db.execute("select 1 from tracks where sha=? and path=?", (sha, path)).fetchone()
            return self._db.execute("select 1 from tracks where sha=?", (sha,)).fetchone()

        with self._lock:
            if known():
                return {"status": "duplicate", "id": None, "readable": True}
        points = bbox = resort = date = None
        readable = True
        try:
            segs = parse_points(original)
            flat = [p for seg in segs for p in seg]
            points, resort = len(flat), guess_resort(flat, self._resorts or [])
            box = bbox_of(segs)
            bbox = json.dumps(box, separators=(",", ":")) if box else None
            if flat[0][3] is not None:
                date = datetime.fromtimestamp(flat[0][3], timezone.utc).strftime("%Y-%m-%d")
        except GpxError:
            readable = False
        date = date_from_name(os.path.basename(path)) or date
        orig = "a-" + secrets.token_urlsafe(16)
        final = self._original_path(orig)
        tmp = final + ".tmp"
        with open(tmp, "wb") as f:
            f.write(gzip.compress(original, mtime=0))
        os.replace(tmp, final)
        try:
            with self._lock:
                if known():
                    os.remove(final)
                    return {"status": "duplicate", "id": None, "readable": readable}
                stem = os.path.basename(path)
                stem = stem[:-4] if stem.lower().endswith(".gpx") else stem
                base = unique_name(stem, set())
                esc = base.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
                taken = {r[0] for r in self._db.execute(
                    "select id from tracks where id=? or id like ? escape '\\'", (base, esc + " (%"))}
                tid = unique_name(stem, taken)
                with self._db:
                    self._db.execute(
                        "insert into tracks(id, source, orig, path, sha, resort, date, state, checked, points, "
                        "bbox, added) values(?,?,?,?,?,?,?,?,?,?,?,?)",
                        (tid, "archive", orig, path, sha, resort, date, "map" if on_map else "unsorted",
                         1 if on_map else 0, points, bbox, self._today()))
        except BaseException:
            try:
                os.remove(final)
            except FileNotFoundError:
                pass
            raise
        return {"status": "added", "id": tid, "readable": readable, "resort": resort}

    def edited_parts(self, upload_id, edits):
        """[(part n, hidden, [piece, ...])] for an edited upload: `apply_edits` over all its parts,
        grouped by the part each piece came from (a part left with no piece is left out)."""
        parts = self._day_parts(upload_id)
        grouped = {}
        for source, pts in apply_edits([p for _, p in parts], edits):
            grouped.setdefault(source, []).append(pts)
        return [(n, parts[n][0], grouped[n]) for n in sorted(grouped)]

    def _insert_day_track(self, upload_id, added, parts):
        """The tracks row of a stored upload; `parts` are lists of points (lat, lon, ...)."""
        flat = [p for part in parts for p in part]
        resort = guess_resort(flat, self._resorts or [])
        bbox = bbox_of(parts)
        self._db.execute(
            "insert or ignore into tracks(id, source, orig, resort, state, points, bbox, added) "
            "values(?,?,?,?,?,?,?,?)",
            ("day-" + upload_id, "day", upload_id, resort, "map", len(flat),
             json.dumps(bbox, separators=(",", ":")) if bbox else None, added))

    def backfill_tracks(self):
        """A tracks row for every upload without one (stored before the track model), one upload at a time."""
        with self._lock:
            ids = self._db.execute("select u.id, u.added from uploads u where not exists "
                                   "(select 1 from tracks t where t.id='day-'||u.id)").fetchall()
        for upload_id, added in ids:
            try:
                with self._lock, self._db:
                    parts = [json.loads(r[0]) for r in self._db.execute(
                        "select points from parts where upload=? order by n", (upload_id,))]
                    if self._db.execute("select 1 from uploads where id=?", (upload_id,)).fetchone():
                        self._insert_day_track(upload_id, added, parts)
            except Exception as e:  # one unreadable upload must not stop the service from starting
                print(f"track backfill: upload {upload_id} skipped ({type(e).__name__})", file=sys.stderr, flush=True)

    # -- the studio's lists --

    def _open_report_items(self):
        """Open track/descent report items (as `_report_items` gives them) with the id of their track."""
        out = []
        for item in self._report_items():
            if item["kind"] in ("track", "descent"):
                out.append((item, self._track_id_of(item["kind"], item["target"])))
        return out

    def studio_resorts(self):
        with self._lock:
            counts = {}

            def slot(resort):
                return counts.setdefault(resort, {"resort": resort, "new": 0, "reports": 0, "unsorted": 0})
            for resort, state, checked, hidden in self._db.execute(
                    "select t.resort, t.state, case when t.source='day' then "
                    "coalesce((select max(p.official) from parts p where p.upload=t.orig), 0) else t.checked end, "
                    "case when t.source='day' then "
                    "coalesce((select min(p.hidden) from parts p where p.upload=t.orig), 0) "
                    "else exists(select 1 from hidden_tracks h where h.name=t.id) end "
                    "from tracks t where t.state != 'bin'"):
                c = slot(resort)
                if hidden:  # hiding it was the decision; an open report about it still counts below
                    continue
                if state == "unsorted":
                    c["unsorted"] += 1
                elif not checked:
                    c["new"] += 1
            for item, tid in self._open_report_items():
                if tid is None:
                    slot(None)["reports"] += 1
                    continue
                r = self._db.execute("select resort, state from tracks where id=?", (tid,)).fetchone()
                if r[1] != "bin":
                    slot(r[0])["reports"] += 1
            named = sorted((c for k, c in counts.items() if k is not None), key=lambda c: c["resort"])
            return named + ([counts[None]] if None in counts else [])

    def _warnings(self, track_id, source, orig, resort):
        """The track's (warnings, km): read from `tracks.warn` and `tracks.km`, worked out from its points
        (after edits) on first use, and again whenever the warnings were cleared."""
        cached, edits, km = self._db.execute("select warn, edits, km from tracks where id=?", (track_id,)).fetchone()
        if cached is not None and km is not None:
            return json.loads(cached), km
        if source == "day":
            pieces = [pts for _, pts in self._day_parts(orig)]
        else:
            try:
                pieces = [[list(p) for p in seg] for seg in self._archive_segments(orig)]
            except (OSError, EOFError, zlib.error, GpxError):
                pieces = []
        if edits:  # the warnings are about the points the map gets
            pieces = [pts for _, pts in apply_edits(pieces, json.loads(edits))]
        centre = next(((lat, lon) for name, lat, lon in self._resorts if name == resort), None)
        found, km = track_warnings(pieces, centre), track_km(pieces)
        self._db.execute("update tracks set warn=?, km=? where id=?", (json.dumps(found), km, track_id))
        return found, km

    def studio_resort(self, resort):
        with self._lock:
            where, args = ("t.resort is null", ()) if resort is None else ("t.resort=?", (resort,))
            rows = self._db.execute(ROW_SQL + f"where t.state != 'bin' and {where} order by t.added desc, t.id",
                                    args).fetchall()
            tracks = [self._row_of(r) for r in rows]
            with self._db:
                for t in tracks:
                    found, t["km"] = self._warnings(t["id"], t["source"], self._core(t["id"])[1], t["resort"])
                    t["warnings"] = found + t["warnings"]
            ids = {t["id"] for t in tracks}
            reports = []
            for item, tid in self._open_report_items():
                if tid is None:
                    if resort is None:
                        reports.append({**item, "track": item["target"]})
                elif tid in ids:
                    reports.append({**item, "track": tid})
            return {"tracks": tracks, "reports": reports}

    def bin_list(self):
        with self._lock:
            return [self._row_of(r) for r in self._db.execute(
                ROW_SQL + "where t.state='bin' order by t.changed desc, t.id")]

    # -- actions --

    def _resolve_reports(self, track_id, source, orig):
        self._db.execute("update reports set resolved=1 where kind='track' and target=?", (track_id,))
        if source == "day":
            self._db.execute("update reports set resolved=1 where kind='descent' and target in "
                             "(select id from parts where upload=?)", (orig,))

    def _meta_fields(self, source, body):
        allowed = META_DAY if source == "day" else META_ARCHIVE
        fields = {}
        for k in ("resort", "skier", "date"):
            if k in body:
                if k not in allowed:
                    raise StoreError(400, "bad_meta")
                fields[k] = self._date(body[k]) if k == "date" else _text(body[k])
        if not fields or any(k not in ("id", "action", "new") + META_ARCHIVE for k in body):
            raise StoreError(400, "bad_meta")
        # a misspelt name would start a resort of its own: a new one has to be meant ("new": true)
        name = fields.get("resort")
        if name and self._resorts and body.get("new") is not True and not any(r[0] == name for r in self._resorts) \
                and not self._db.execute("select 1 from tracks where resort=? limit 1", (name,)).fetchone():
            raise StoreError(409, "unknown_resort")
        return fields

    def _date(self, value):
        if value is None:
            return None
        try:
            if not isinstance(value, str) or not DATE_RE.fullmatch(value):
                raise ValueError
            d = datetime.strptime(value, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        except ValueError:
            raise StoreError(400, "bad_meta") from None
        if not DATE_MIN <= d <= datetime.fromtimestamp(self._now(), timezone.utc) + timedelta(days=1):
            raise StoreError(400, "bad_meta")
        return value

    def _plan_action(self, track_id, action, body):
        """Check one action on one track and return (fields it touches, apply). Call with the lock held;
        nothing is written until `apply` runs."""
        core = self._core(track_id)
        if core is None:
            raise StoreError(404, "not_found")
        source, orig, state, was = core
        body = body if isinstance(body, dict) else {}
        if action == "restore":
            if state != "bin":
                raise StoreError(409, "not_in_bin")
        elif state == "bin":
            raise StoreError(409, "in_bin")
        now = self._now()

        def stamp():
            self._db.execute("update tracks set changed=? where id=?", (now, track_id))

        if action == "unofficial":  # the approval stays, and nothing on the map waits for this: no stamp
            def apply():
                self._db.execute("update tracks set official=0 where id=?", (track_id,))
            keys = ("official",)
        elif action == "hide":
            if source == "day":
                def apply():
                    self._db.execute("update parts set hidden=1 where upload=?", (orig,))
                    self._resolve_reports(track_id, source, orig)
                    stamp()
                keys = ("parts", "open")
            else:
                def apply():
                    self._db.execute("insert or ignore into hidden_tracks(name) values(?)", (track_id,))
                    self._resolve_reports(track_id, source, orig)
                    stamp()
                keys = ("hidden", "open")
        elif action == "official":  # approves the file as well
            if source == "day":
                def apply():
                    self._db.execute("update parts set official=1, hidden=0 where upload=?", (orig,))
                    self._db.execute("update tracks set official=1 where id=?", (track_id,))
                    self._resolve_reports(track_id, source, orig)
                    stamp()
                keys = ("parts", "official", "open")
            else:
                def apply():
                    self._db.execute("update tracks set checked=1, official=1, "
                                     "state=case when state='unsorted' then 'map' else state end where id=?",
                                     (track_id,))
                    self._db.execute("delete from hidden_tracks where name=?", (track_id,))
                    self._resolve_reports(track_id, source, orig)
                    stamp()
                keys = ("state", "checked", "official", "hidden", "open")
        elif action == "accept":  # `official` is read only: Undo is refused while a later Official stands on this
            if source == "day":
                def apply():
                    self._db.execute("update parts set official=1, hidden=0 where upload=?", (orig,))
                    self._resolve_reports(track_id, source, orig)
                    stamp()
                keys = ("parts", "official", "open")
            else:
                def apply():
                    self._db.execute("update tracks set checked=1, "
                                     "state=case when state='unsorted' then 'map' else state end where id=?",
                                     (track_id,))
                    stamp()
                keys = ("state", "checked", "official")
        elif action == "bin":
            def apply():
                self._db.execute("update tracks set was=state, state='bin' where id=?", (track_id,))
                self._resolve_reports(track_id, source, orig)
                stamp()
            keys = ("state", "was", "open")
        elif action == "restore":
            def apply():
                self._db.execute("update tracks set state=coalesce(was,'map'), was=null where id=?",
                                 (track_id,))
                stamp()
            keys = ("state", "was")
        elif action == "edits":
            if set(body) - {"id", "action", "edits"} or "edits" not in body:
                raise StoreError(400, "bad_edits")
            raw = body["edits"]
            if raw is None:
                value = None
            else:
                pieces = self.track_points(track_id)
                if not pieces["editable"]:
                    raise StoreError(409, "not_editable")
                try:
                    value = normalize_edits(raw, [len(p) for p in pieces["pieces"]])
                except EditError as e:
                    raise StoreError(400, e.code) from None
            text = None if value is None else json.dumps(value, separators=(",", ":"))

            def apply():
                self._db.execute("update tracks set edits=?, warn=null where id=?", (text, track_id))
                stamp()
            keys = ("edits",)
        elif action == "put_back":
            if source != "day":
                raise StoreError(400, "bad_action")
            span = self._span_of(body)
            restored = with_span(self._restored(orig), span)
            if len(restored) > MAX_RESTORED:
                raise StoreError(409, "cannot_put_back")

            def apply():
                self._rebuild(orig, restored, span)
                stamp()
            keys = ("restored", "parts", "edits")
        else:
            fields = self._meta_fields(source, body)

            def apply():
                cols = list(fields)
                # the warnings depend on the resort's centre: drop the cache (km with it, they are cached together)
                stale = ", warn=null, km=null" if "resort" in fields else ""
                self._db.execute("update tracks set " + ", ".join(f"{k}=?" for k in cols) + stale + " where id=?",
                                 [fields[k] for k in cols] + [track_id])
                stamp()
            keys = tuple(fields)
        return keys, apply

    def track_action(self, account, track_id, action, body):
        if action not in ACTIONS:
            raise StoreError(400, "bad_action")
        with self._lock:
            keys, apply = self._plan_action(track_id, action, body)
            log = self._act(account, action, "track", track_id, keys, apply)
            return {**self.track_row(track_id), "log": log}

    def track_actions(self, account, ids, action, body):
        """`track_action` on many tracks: one transaction, one log row `batch:<action>` holding what each
        applied track had before and after (Undo reverts them all or none). A binned or unknown id is
        reported and skipped. -> {"results": [{"id", "ok", "error"}], "log": row id or None}"""
        if action not in BATCH_ACTIONS:
            raise StoreError(400, "bad_action")
        if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
            raise StoreError(400, "bad_request")
        if len(ids) > BATCH_MAX:
            raise StoreError(400, "too_many")
        results, before, after = [], {}, {}
        with self._lock, self._db:
            for track_id in dict.fromkeys(ids):
                try:
                    keys, apply = self._plan_action(track_id, action, body)
                except StoreError as e:
                    results.append({"id": track_id, "ok": False, "error": e.code})
                    continue
                before[track_id] = self._read_track(track_id, keys)
                apply()
                after[track_id] = self._read_track(track_id, keys)
                results.append({"id": track_id, "ok": True, "error": None})
            log = None
            if before:
                log = self._insert_log(account, self.role_of(account) or "owner", "batch:" + action,
                                       "tracks", "", before, after)
        return {"results": results, "log": log}


    def empty_bin(self, account):
        """Delete the binned tracks for good: rows, reports, originals. The one way an original goes."""
        with self._lock:
            rows = self._db.execute("select id, source, orig from tracks where state='bin' order by id").fetchall()
            with self._db:
                for tid, source, orig in rows:
                    if source == "day":
                        self._drop_upload_rows(orig)
                        self._db.execute("delete from uploads where id=?", (orig,))
                    else:
                        self._db.execute("delete from reports where kind='track' and target=?", (tid,))
                        self._db.execute("delete from hidden_tracks where name=?", (tid,))
                    self._db.execute("delete from tracks where id=?", (tid,))
                self._insert_log(account, self.role_of(account) or "owner", "empty_bin", "bin", "",
                                 [r[0] for r in rows], None, note=True)
            for _, _, orig in rows:
                self._remove_original(orig)
            self._note_deleted(uploads=[orig for _, source, orig in rows if source == "day"])
            return len(rows)

"""Re-clean the stored days with the current cleaning rules, keeping the editor's work.

    python3 -m day.reclean [--data DIR] [--dry-run] [--open-old-ends]
    python3 -m day.reclean [--data DIR] --revert RUN

Every upload that still has its original (originals/<id>.gpx.gz), the bin included, goes through
`clean_day` again (with the resort list, as the server does) and its parts are replaced. It reads
the local day store only: nothing is uploaded and no network is used. The day server need not be
stopped. An upload whose new parts equal the stored ones is left alone, so a second run with the
same rule changes nothing.

A day added before OPEN_ENDS_SINCE keeps the cut at both its ends also where it starts or ends at a lift or on
a slope: until then the privacy notice said that the first and last 300 m of every day are cut. With
--open-old-ends those days follow the newer rule too.

What stays and what carries over:
- Upload-level state stays: checked, bin/map state, date, resort, reports on the day, the owner.
- Part flags (hidden, official) carry over by time: a new part takes the flags of the old part it
  overlaps most in time (a part's absolute time is found by matching its first and last point in
  the original), and is hidden as well when any old part it overlaps was hidden (two old runs can
  become one). A new part that overlaps no old part is hidden when any old part of that
  upload was hidden (so a day the editor hid as a whole stays hidden) and is never official; with
  nothing hidden it gets the defaults.
- A report on a run moves to the new part with the most overlap; with none it stays on the day, as
  a report on the whole track, and is listed.
- Trims and cuts (tracks.edits) carry over by time: an edit index becomes the time of that point,
  then the new points by that time: a trim start snaps inward to the first new point at or after
  it, a trim end to the last one at or before it, a cut covers the new points inside its span. A
  cut that ran to an edge of an old part also covers the new points beyond that edge, as far as the
  next old part, and is listed. An
  edit that cannot be placed at all is never dropped: the upload's new runs are all hidden and it is
  listed, so a trimmed track cannot go public untrimmed.
- Before anything is replaced the old rows go into the table reclean_backup, one row per upload and
  run: `--revert RUN` puts them back (parts, flags, edits, reports and duplicate fingerprints as
  they were). Changes made to those uploads after the run are lost by a revert.
- One log row `reclean` (counts: re-cleaned, flags carried, edits carried, items listed). The items
  listed are printed. `--dry-run` prints the same numbers and changes nothing.

The duplicate-check fingerprints of a re-cleaned upload are refreshed only when DAY_SECRET is set
(the same value as the server's) and it reproduces the stored file fingerprint of that upload.
"""
import argparse
import bisect
import gzip
import json
import os
import sys

from .clean import CleanError, clean_day
from .edits import EditError, normalize_edits
from .fingerprint import fingerprint
from .gpx import GpxError, parse_gpx
from .resorts import bbox_of, load_resorts
from .slopes import load_slopes
from .store import DayStore

OPEN_ENDS_SINCE = "2026-12-28"  # the notice with the newer rule is valid from this day
TIME_SLACK_S = 1.0  # clean rounds part times to whole seconds; an edit within this of a part is inside it

BACKUP_SQL = """
create table if not exists reclean_backup(
  run integer not null, upload text not null, parts_json text not null, edits_json text,
  extra_json text, primary key(run, upload));
"""


def _dump(value):
    return json.dumps(value, separators=(",", ":"))


def _locate(parts, segments):
    """The absolute start (unix s) of each stored part, found by matching its first and last point
    (and the seconds between them) in the original's points; None for a part not found."""
    by_place = {}
    for seg in segments:
        for p in seg:
            by_place.setdefault((p[0], p[1]), []).append(p[3])
    out = []
    for pts in parts:
        first, last = pts[0], pts[-1]
        found = None
        for t in by_place.get((first[0], first[1]), ()):
            if any(abs(u - (t + last[3])) <= TIME_SLACK_S for u in by_place.get((last[0], last[1]), ())):
                found = t
                break
        out.append(found)
    return out


def _spans(parts, starts):
    return [None if s is None else (s, s + pts[-1][3]) for pts, s in zip(parts, starts)]


def _best_overlap(span, others):
    """Index of the span in `others` that overlaps `span` most in time, or None when none does."""
    if span is None:
        return None
    best, best_o = None, 0.0
    for i, o in enumerate(others):
        if o is None:
            continue
        ov = min(span[1], o[1]) - max(span[0], o[0])
        if ov > best_o:
            best, best_o = i, ov
    return best


def _carry_edits(edits, old_parts, old_starts, new_parts, new_starts, say):
    """(new edits dict or None, items carried, unsafe) for `edits` over the old parts' flat points.

    Fails closed. The time of an edited point is looked up in the new points: a trim start snaps inward to
    the first new point at or after its time, a trim end to the last one at or before it, and a cut covers
    the new points whose time lies inside its span. A cut that leaves under 2 points (nothing apply_edits
    would publish) before the end of an old part also covers every new point after it, up to where the next
    old part starts; the same before a part's start. New points there were never seen by the editor, and they
    lie right beside what was cut away. An edit that cannot be mapped (no time for the point or for the
    neighbouring part, a trim with no new point inside its window, or new parts that overlap in time) is not
    dropped: `unsafe` is True and the caller keeps the upload hidden, because a dropped trim would publish the
    part the editor cut away."""
    old_t, edges = [], []  # edges: (part, its first flat index, its last)
    for k, (pts, s) in enumerate(zip(old_parts, old_starts)):
        edges += [(k, len(old_t), len(old_t) + len(pts) - 1)] * len(pts)
        old_t += [None if s is None else s + p[3] for p in pts]
    new_t = [s + p[3] for pts, s in zip(new_parts, new_starts) for p in pts]

    def time_of(i):
        return old_t[i] if 0 <= i < len(old_t) else None

    def window(i, j):
        """(first, last) new indices with time inside the old points i..j, or None."""
        ta, tb = time_of(i), time_of(j)
        if ta is None or tb is None:
            return None
        a, b = bisect.bisect_left(new_t, ta), bisect.bisect_right(new_t, tb) - 1
        return (a, b) if a <= b else None

    def widened(i, j):
        """The new indices (a, b) a cut of the old points i..j takes, and those inside its time span; None when
        a neighbouring old part that bounds it has no time."""
        inside = a, b = bisect.bisect_left(new_t, time_of(i)), bisect.bisect_right(new_t, time_of(j)) - 1
        k, first, _ = edges[i]
        if i <= first + 1:
            if k and old_starts[k - 1] is None:
                return None
            a = bisect.bisect_right(new_t, old_starts[k - 1] + old_parts[k - 1][-1][3]) if k else 0
        k, _, final = edges[j]
        if j >= final - 1:
            if k + 1 < len(old_parts) and old_starts[k + 1] is None:
                return None
            b = bisect.bisect_left(new_t, old_starts[k + 1]) - 1 if k + 1 < len(old_parts) else total - 1
        return (min(a, inside[0]), max(b, inside[1])), inside  # never less, also when the old parts touch or overlap

    total = len(new_t)
    if any(b < a for a, b in zip(new_t, new_t[1:])):  # the lookups by time need them in order
        say("the runs of the new track overlap in time: the upload is kept hidden")
        return None, 0, True
    keep = edits.get("keep")
    new_keep = None
    if keep:
        w = window(keep[0], keep[1])
        if w is None:
            say("the trim cannot be placed on the new track: the upload is kept hidden")
            return None, 0, True
        new_keep = [w[0], w[1]]
    lo, hi = new_keep if new_keep else (0, total - 1)
    cuts, last = [], -1
    for n, (ca, cb) in enumerate(sorted(edits.get("cuts") or [])):
        w = None if time_of(ca) is None or time_of(cb) is None else widened(ca, cb)
        if w is None:
            say(f"cut {n + 1} cannot be placed on the new track: the upload is kept hidden")
            return None, 0, True
        (a, b), (ia, ib) = w
        a, b = max(a, lo), min(b, hi)
        if a > b:
            continue  # no new point to cut, or the cut lies outside the trim: it removes nothing
        a = max(a, last + 1)
        if a > b:
            continue  # covered by the cut before it
        cuts.append([a, b])
        last = b
        beyond = b - a + 1 - max(0, min(b, ib) - max(a, ia) + 1)
        if beyond:
            say(f"cut {n + 1} ran to the edge of a stored run: extended over {beyond} new points beyond it")
    try:
        value = normalize_edits({"keep": new_keep, "cuts": cuts}, [len(p) for p in new_parts])
    except EditError:
        say("the trims and cuts leave nothing of the new track: the upload is kept hidden")
        return None, 0, True
    return value, (0 if value is None else (value["keep"] is not None) + len(value["cuts"])), False


class Plan:
    """What re-cleaning one upload would change; built without writing anything."""

    def __init__(self, upload_id):
        self.upload = upload_id
        self.listed = []
        self.flags = 0
        self.edits = 0
        self.unsafe = False

    def say(self, text):
        self.listed.append(f"{self.upload}: {text}")


def _read_original(store, upload_id):
    with open(store._original_path(upload_id), "rb") as f:
        return gzip.decompress(f.read())


def plan_upload(store, upload_id, resorts, secret=None, on_slope=None):
    """A Plan, or None when the stored parts already equal the re-cleaned ones. Raises
    FileNotFoundError, GpxError or CleanError when the upload cannot be re-cleaned."""
    original = _read_original(store, upload_id)
    segments = parse_gpx(original)
    result = clean_day(segments, resorts, on_slope)
    new_parts = [[list(p) for p in part["points"]] for part in result["parts"]]
    with store._lock:
        rows = store._db.execute("select id, n, points, official, hidden from parts where upload=? order by n",
                                 (upload_id,)).fetchall()
        edits_text = store._db.execute("select edits from tracks where id=?", ("day-" + upload_id,)).fetchone()
        reports = store._db.execute(
            "select account, kind, target, reason, resolved from reports where kind='descent' and target in (%s)"
            % ",".join("?" * len(rows)), [r[0] for r in rows]).fetchall() if rows else []
        fps = store._db.execute("select kind, value from fingerprints where upload=?", (upload_id,)).fetchall()
    old_parts = [json.loads(r[2]) for r in rows]
    if old_parts == new_parts:
        return None
    plan = Plan(upload_id)
    plan.rows, plan.reports, plan.fingerprints = rows, reports, fps
    plan.edits_text = edits_text[0] if edits_text else None
    plan.new_parts, plan.result = new_parts, result
    old_starts = _locate(old_parts, segments)
    new_starts = [float(s) for s in result["starts"]]
    old_spans, new_spans = _spans(old_parts, old_starts), _spans(new_parts, new_starts)
    for r, s in zip(rows, old_starts):
        if s is None:
            plan.say(f"stored run {r[1] + 1} was not found in the original: its flags and reports cannot move")

    plan.flags_of = []  # (official, hidden) per new part
    taken, kept_hidden = set(), set()  # old parts whose flags went to a new one
    any_hidden = any(r[4] for r in rows)
    for span in new_spans:
        i = _best_overlap(span, old_spans)
        # A new run that overlaps no old run is hidden when any old run of the upload was (a day the editor hid
        # as a whole stays hidden), and never official: the safe side of both flags.
        if i is None:
            plan.flags_of.append((0, 1 if any_hidden else 0))
        else:  # two old runs can become one: what was hidden in either stays hidden
            hidden = [k for k, o in enumerate(old_spans) if rows[k][4] and _best_overlap(span, [o]) is not None]
            kept_hidden.update(hidden)
            plan.flags_of.append((rows[i][3], 1 if hidden else 0))
            plan.flags += bool(rows[i][3] or hidden)
        taken.add(i)
    for k, r in enumerate(rows):
        lost = [name for name, gone in (("official", r[3] and k not in taken),
                                        ("hidden", r[4] and k not in taken and k not in kept_hidden)) if gone]
        if lost:
            plan.say(f"stored run {r[1] + 1}: its {' and '.join(lost)} flag is gone (no new run takes it over)")

    ids = {r[0]: k for k, r in enumerate(rows)}
    with store._lock:  # reports on the whole day already there stay as they are
        whole = store._db.execute("select account from reports where kind='track' and target=?",
                                  ("day-" + upload_id,)).fetchall()
    plan.moved, plan.converted = [], []  # report rows as they will be, (account, kind, target, reason, resolved)
    landed = {}
    for account, _kind, target, reason, resolved in reports:
        j = _best_overlap(old_spans[ids[target]], new_spans)
        if j is not None:
            if (account, j) in landed:  # one report per account and run: the later one is not stored
                plan.say(f"reports of one account on runs {landed[(account, j)] + 1} and {ids[target] + 1} now sit on "
                         f"one run: only one is kept")
            else:
                landed[(account, j)] = ids[target]
            plan.moved.append((account, "descent", f"{upload_id}-{j}", reason, resolved))
        else:
            plan.say(f"a report on run {ids[target] + 1} overlaps no new run: it stays on the whole day")
            if not any(account == x[0] for x in whole):
                plan.converted.append((account, "track", "day-" + upload_id, reason, resolved))

    plan.new_edits = None
    if plan.edits_text:
        plan.new_edits, plan.edits, unsafe = _carry_edits(json.loads(plan.edits_text), old_parts, old_starts,
                                                          new_parts, new_starts, plan.say)
        plan.unsafe = unsafe
        if unsafe:  # fail closed: the editor's trim is lost, so the new runs stay off the map
            plan.flags_of = [(o, 1) for o, _h in plan.flags_of]
            plan.say("the old trims and cuts are kept as stored but may not fit the new runs: redo them in the studio before unhiding")

    plan.refresh_fp = False
    if secret:
        plan.new_fp = fingerprint(original, result)
        old_file = [v for k, v in fps if k == "file"]
        if old_file and store._fp_value("file", plan.new_fp.file) in old_file:
            plan.refresh_fp = True
        elif old_file:
            plan.say("DAY_SECRET does not reproduce the stored file fingerprint: duplicate keys not refreshed")
    return plan


def _apply(store, run, plan):
    db, upload = store._db, plan.upload
    extra = {"reports": [list(r) for r in plan.reports], "fingerprints": [list(f) for f in plan.fingerprints],
             "after_reports": [[r[0], r[1], r[2]] for r in plan.moved + plan.converted]}
    with store._lock, db:
        db.execute("insert into reclean_backup(run, upload, parts_json, edits_json, extra_json) values(?,?,?,?,?)",
                   (run, upload, _dump([list(r) for r in plan.rows]), plan.edits_text, _dump(extra)))
        db.execute("delete from reports where kind='descent' and target in (select id from parts where upload=?)",
                   (upload,))
        stay = {f"{upload}-{n}" for n in range(len(plan.new_parts))}
        store._remember_gone([r[0] for r in db.execute("select id from parts where upload=?", (upload,))
                              if r[0] not in stay])
        db.execute("delete from parts where upload=?", (upload,))
        for n, (points, (official, hidden)) in enumerate(zip(plan.new_parts, plan.flags_of)):
            db.execute("insert into parts(id, upload, n, points, official, hidden) values(?,?,?,?,?,?)",
                       (f"{upload}-{n}", upload, n, _dump(points), official, hidden))
        db.executemany("insert or ignore into reports(account, kind, target, reason, resolved) values(?,?,?,?,?)",
                       plan.moved + plan.converted)
        _refresh_track(store, upload, plan.new_parts,
                       plan.edits_text if plan.unsafe else (_dump(plan.new_edits) if plan.new_edits else None))
        if plan.refresh_fp:
            db.execute("delete from fingerprints where upload=?", (upload,))
            db.executemany("insert into fingerprints(upload, kind, value) values(?,?,?)",
                           store._fp_rows(upload, plan.new_fp))


def _refresh_track(store, upload, parts, edits_text):
    """The tracks row's point count, bbox, edits and change stamp after the parts changed. Lock held."""
    box = bbox_of(parts)
    store._db.execute("update tracks set points=?, bbox=?, edits=?, changed=?, warn=null where id=?",
                      (sum(len(p) for p in parts), _dump(box) if box else None, edits_text, store._now(),
                       "day-" + upload))


def _next_run(store):
    with store._lock:
        (n,) = store._db.execute("select coalesce(max(run), 0) from reclean_backup").fetchone()
    return n + 1


def reclean(store, resorts, dry_run=False, secret=None, out=print, on_slope=None, open_old_ends=False):
    """Re-clean every upload with an original. -> {"run", "reclean", "flags", "edits", "listed", "unchanged",
    "skipped"}; the listed items are printed through `out`."""
    with store._lock:
        ids = store._db.execute("select id, added from uploads order by rowid").fetchall()
    run = None
    done = flags = edits = unchanged = 0
    listed, skipped = [], 0
    for upload_id, added in ids:
        try:
            plan = plan_upload(store, upload_id, resorts, secret,
                               on_slope if open_old_ends or added >= OPEN_ENDS_SINCE else None)
        except FileNotFoundError:
            skipped += 1  # no original: nothing to re-clean from
            continue
        except (GpxError, CleanError, OSError, EOFError) as e:
            skipped += 1
            listed.append(f"{upload_id}: could not be re-cleaned ({getattr(e, 'code', type(e).__name__)}), kept as it is")
            continue
        if plan is None:
            unchanged += 1
            continue
        if not dry_run:
            if run is None:  # the first change of this run: make the backup table, take the next run id
                with store._lock, store._db:
                    store._db.executescript(BACKUP_SQL)
                run = _next_run(store)
            _apply(store, run, plan)
        done += 1
        flags += plan.flags
        edits += plan.edits
        listed += plan.listed
    counts = {"reclean": done, "flags": flags, "edits": edits, "listed": len(listed)}
    if not dry_run and done:
        store.log_note("reclean", "reclean", "reclean", str(run), after=counts, role="owner")
    for line in listed:
        out(f"  not carried over: {line}")
    out(f"reclean{' (dry run)' if dry_run else ''}: {done} re-cleaned, {flags} flags carried, {edits} edits carried, "
        f"{len(listed)} items listed ({unchanged} already up to date, {skipped} without a usable original)"
        + (f", run {run}" if run is not None and done else ""))
    return {"run": run, **counts, "unchanged": unchanged, "skipped": skipped, "listed_items": listed}


def revert(store, run, out=print):
    """Put the parts, flags, edits, reports and fingerprints of `run` back. -> number of uploads restored."""
    with store._lock:
        try:
            rows = store._db.execute("select upload, parts_json, edits_json, extra_json from reclean_backup where run=? "
                                     "order by rowid", (run,)).fetchall()
        except Exception:
            rows = []
    if not rows:
        out(f"revert: no run {run}")
        return 0
    restored, listed = 0, []
    for upload, parts_json, edits_json, extra_json in rows:
        saved = json.loads(parts_json)
        extra = json.loads(extra_json) if extra_json else {}
        with store._lock, store._db:
            db = store._db
            if not db.execute("select 1 from uploads where id=?", (upload,)).fetchone():
                listed.append(f"{upload}: the upload is gone, nothing restored")
                continue
            # reports made after the run on the new runs move to the restored runs by time overlap
            ours = {tuple(k) for k in extra.get("after_reports", [])}
            late = [r for r in db.execute(
                "select account, kind, target, reason, resolved from reports where kind='descent' and target in "
                "(select id from parts where upload=?)", (upload,)) if (r[0], r[1], r[2]) not in ours]
            late_spans, old_spans = {}, []
            try:
                segments = parse_gpx(_read_original(store, upload))
                cur = [(r[0], json.loads(r[1])) for r in db.execute(
                    "select id, points from parts where upload=? order by n", (upload,))]
                cur_spans = dict(zip([c[0] for c in cur], _spans([c[1] for c in cur], _locate([c[1] for c in cur], segments))))
                old_spans = _spans([json.loads(r[2]) for r in saved], _locate([json.loads(r[2]) for r in saved], segments))
                late_spans = cur_spans
            except (OSError, EOFError, GpxError):
                pass
            moved = []
            for account, kind, target, reason, resolved in late:
                i = _best_overlap(late_spans.get(target), old_spans)
                if i is None:
                    listed.append(f"{upload}: a report made since the run overlaps no restored run")
                else:
                    moved.append((account, kind, saved[i][0], reason, resolved))
            for account, kind, target in ours:
                db.execute("delete from reports where account=? and kind=? and target=?", (account, kind, target))
            db.execute("delete from reports where kind='descent' and target in (select id from parts where upload=?)",
                       (upload,))
            back = {s[0] for s in saved}
            store._remember_gone([r[0] for r in db.execute("select id from parts where upload=?", (upload,))
                                  if r[0] not in back])
            db.execute("delete from parts where upload=?", (upload,))
            for pid, n, points, official, hidden in saved:
                db.execute("insert into parts(id, upload, n, points, official, hidden) values(?,?,?,?,?,?)",
                           (pid, upload, n, points, official, hidden))
            db.executemany("insert or ignore into reports(account, kind, target, reason, resolved) values(?,?,?,?,?)",
                           [tuple(r) for r in extra.get("reports", [])] + moved)
            _refresh_track(store, upload, [json.loads(r[2]) for r in saved], edits_json)
            if extra.get("fingerprints"):
                db.execute("delete from fingerprints where upload=?", (upload,))
                db.executemany("insert into fingerprints(upload, kind, value) values(?,?,?)",
                               [(upload, k, v) for k, v in extra["fingerprints"]])
            db.execute("delete from reclean_backup where run=? and upload=?", (run, upload))
            restored += 1
    store.log_note("reclean", "reclean_revert", "reclean", str(run), after={"restored": restored}, role="owner")
    for line in listed:
        out(f"  note: {line}")
    out(f"revert: run {run}: {restored} uploads restored")
    return restored


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=os.environ.get("DAY_DATA", "/var/lib/skimap-day"))
    ap.add_argument("--dry-run", action="store_true", help="print the numbers, change nothing")
    ap.add_argument("--open-old-ends", action="store_true",
                    help=f"days added before {OPEN_ENDS_SINCE} also keep an end that is at a lift or on a slope")
    ap.add_argument("--revert", type=int, metavar="RUN", help="put the parts and edits of that run back")
    args = ap.parse_args(argv)
    if args.revert is not None and args.dry_run:
        ap.error("--revert cannot be combined with --dry-run")
    secret = os.environ.get("DAY_SECRET", "").strip()
    store = DayStore(args.data, secret.encode("utf-8"), (), prune_push=False, resorts=load_resorts())
    if args.revert is not None:
        revert(store, args.revert)
    else:
        reclean(store, store.resorts, dry_run=args.dry_run, secret=secret or None, on_slope=load_slopes(),
                open_old_ends=args.open_old_ends)
        if not secret:
            print("DAY_SECRET is not set: the duplicate-check fingerprints were not refreshed", file=sys.stderr)


if __name__ == "__main__":
    main()

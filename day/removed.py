"""What the automatic cleaning took off a ski day, and putting a part of it back.

`compare` cleans a day as day/clean.py does and tells what is not in its runs. What the privacy cut takes off is never in
the answer. A removed part is named by its span: (from, to) in seconds from the recording's first point, so no clock time
leaves the server or is stored. Design: docs/superpowers/specs/2026-12-29-removed-parts-design.md
"""
import gzip
import json
import logging
import math
import zlib

from .clean import DOWN_GRAD, MAX_SPEED, TRIM_M, CleanError, _dist, clean_day
from .edits import EditError, normalize_edits
from .errors import StoreError
from .gpx import GpxError, parse_gpx

CLIMB_M = 15.0  # a stretch is divided at climbs this high
MIN_PIECE_M = 30.0  # shorter pieces join their neighbour
MIN_STRETCH_M = 15.0  # nothing is said of a shorter stretch
THIN_M = 4.0
LOST_WHY = ("flat", "slow", "short")
WARN_LOST_M = 60.0
WARN_LOST_SHARE = 0.15
MAX_RESTORED = 100
MAX_SPAN_S = 100 * 3600

log = logging.getLogger(__name__)


def _by_climbs(pts, a, b):
    """The stretch a..b divided at its climbs: [(first, last, "lift" or None)]."""
    out, todo = [], [(a, b)]
    while todo:
        a, b = todo.pop()
        low, gain, best = a, 0.0, None
        for x in range(a, b + 1):
            if pts[x][2] <= pts[low][2]:
                low = x
            elif pts[x][2] - pts[low][2] > gain:
                gain, best = pts[x][2] - pts[low][2], (low, x)
        if gain < CLIMB_M:
            if b > a:
                out.append((a, b, None))
            continue
        out.append((*best, "lift"))
        todo += [(a, best[0]), (best[1], b)]
    return sorted(out)


def _stretch(pts, cum, a, b, dropped):
    """The removed parts of the points a..b between two kept runs: [(first, last, why)], each going on from the last."""
    cuts, at = [], a
    for s, e, why in dropped:
        if s >= at and e <= b and e > s:
            cuts += _by_climbs(pts, at, s) + [(s, e, why)]
            at = e
    cuts += _by_climbs(pts, at, b)
    out = []
    for c in cuts:
        if out and min(cum[c[1]] - cum[c[0]], cum[out[-1][1]] - cum[out[-1][0]]) < MIN_PIECE_M:
            last = out.pop()
            longer = c if cum[c[1]] - cum[c[0]] > cum[last[1]] - cum[last[0]] else last
            c = (last[0], c[1], longer[2])
        out.append(c)
    return [(s, e, why or _why(pts, cum, s, e)) for s, e, why in out]


def _why(pts, cum, s, e):
    length, secs = cum[e] - cum[s], pts[e][3] - pts[s][3]
    if secs > 0 and length / secs > MAX_SPEED:
        return "road"
    return "slow" if pts[s][2] - pts[e][2] > DOWN_GRAD * length else "flat"


def _thin(pts):
    out = [pts[0]]
    for p in pts[1:-1]:
        if _dist(out[-1], p) >= THIN_M:
            out.append(p)
    return [[p[0], p[1], p[2]] for p in [*out, pts[-1]]]


def _jump_groups(seg, subs):
    """The points of `seg` that are in no piece of `subs`, with the kept point on either side."""
    kept = {id(p) for sub in subs for p in sub}
    group, before = [], None
    for p in seg:
        if id(p) not in kept:
            group.append(p)
            continue
        if group and before is not None:
            yield [before, *group, p]
        group, before = [], p


def compare(segments, resorts=None, on_slope=None, restored=()):
    """(the cleaned day, {"removed": [{"span", "why", "m", "drop", "points"}], "private": bool}). The cleaned day also has
    "numbers": [metres recorded, metres of drop lost, metres of drop kept]. CleanError as clean_day."""
    trace = {}
    result = clean_day(segments, resorts, on_slope, restored, trace)
    first, removed, lost = trace["first"], [], 0.0

    def add(pts, why, length):
        removed.append({"span": [round(pts[0][3] - first, 3), round(pts[-1][3] - first, 3)], "why": why, "m": round(length),
                        "drop": round(pts[0][2] - pts[-1][2]), "points": _thin(pts)})
    in_run, public = set(), set()
    for pts, cum, kept, dropped in trace["pieces"]:
        public.update(id(p) for p in pts)
        at = 0
        for s, e in [*kept, [len(pts) - 1, len(pts) - 1]]:
            in_run.update(id(p) for p in pts[s:e + 1] if e > s)
            if s > at and cum[s] - cum[at] >= MIN_STRETCH_M:
                for a, b, why in _stretch(pts, cum, at, s, dropped):
                    add(pts[a:b + 1], why, cum[b] - cum[a])
                    if why in LOST_WHY:
                        lost += max(0.0, pts[a][2] - pts[b][2])
            at = e
    for seg, subs in trace["jumps"]:
        for g in _jump_groups(seg, subs):
            if (id(g[0]) in public and id(g[-1]) in public and (id(g[0]) in in_run or id(g[-1]) in in_run)
                    and not any(_dist(p, e) < TRIM_M for p in g for e in trace["ends"])):
                add(g, "jump", sum(_dist(a, b) for a, b in zip(g, g[1:])))
    removed.sort(key=lambda r: r["span"])
    result["first"] = first
    result["numbers"] = [round(trace["total"]), round(lost), round(sum(p["drop"] for p in result["parts"]))]
    return result, {"removed": removed, "private": trace["private"]}


def much_lost(numbers):
    """Is so much descent missing that somebody should look?"""
    return bool(numbers) and numbers[1] >= WARN_LOST_M and numbers[1] >= WARN_LOST_SHARE * (numbers[1] + numbers[2])


def with_span(restored, span):
    """The restored spans with one more, joined where they touch."""
    out = []
    for a, b in sorted([*restored, span]):
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def uncovered(edits, pieces, times, span):
    """`edits` over the points of `pieces` (their `times` in one list), changed so that the points in `span` show."""
    if not edits:
        return edits
    lo, hi = edits["keep"] or (0, len(times) - 1)
    shown = [lo <= i <= hi for i in range(len(times))]
    for a, b in edits["cuts"]:
        shown[a:b + 1] = [False] * (b + 1 - a)
    for i, t in enumerate(times):
        if span[0] - 1 <= t <= span[1] + 1:  # a run's times are whole seconds
            shown[i] = True
    lo = shown.index(True)
    hi = len(shown) - 1 - shown[::-1].index(True)
    cuts = []
    for i in range(lo, hi + 1):
        if not shown[i]:
            if cuts and cuts[-1][1] == i - 1:
                cuts[-1][1] = i
            else:
                cuts.append([i, i])
    return normalize_edits({"keep": [lo, hi], "cuts": cuts}, [len(p) for p in pieces])


class RemovedMixin:
    """The studio's side of it, a mixin of DayStore."""
    on_slope = None  # set by the server: is a place at a lift or on a slope?

    def _read_segments(self, upload_id):
        with open(self._original_path(upload_id), "rb") as f:
            return parse_gpx(gzip.decompress(f.read()))

    def _restored(self, upload_id):
        row = self._db.execute("select restored from uploads where id=?", (upload_id,)).fetchone()
        return json.loads(row[0]) if row and row[0] else []

    def removed_parts(self, track_id):
        """What compare() says of a ski day. The original is read and cleaned outside the lock."""
        with self._lock:
            core = self._core(track_id)
            if core is None:
                raise StoreError(404, "not_found")
            if core[0] != "day":
                return {"removed": [], "private": False}  # an archive file is not cleaned
            restored = self._restored(core[1])
        try:
            return compare(self._read_segments(core[1]), self._resorts, self.on_slope, restored)[1]
        except (OSError, EOFError, zlib.error, GpxError, CleanError):
            raise StoreError(409, "no_original") from None

    def _span_of(self, body):
        """The checked span of a put_back request."""
        span = body.get("span")
        if (set(body) - {"id", "action", "span"} or not isinstance(span, list) or len(span) != 2
                or not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in span)
                or not 0 <= span[0] < span[1] <= MAX_SPAN_S):
            raise StoreError(400, "bad_span")
        return [round(float(v), 3) for v in span]

    def _rebuild(self, upload_id, restored, show=None):
        """Clean the day again with these spans put back, in the caller's transaction (lock held). Flags, reports, trims
        and cuts are carried over. `show`: the span just put back; with it, a day that would not change or whose trims
        cannot be carried over is refused."""
        from .reclean import plan_upload, replace_parts  # it imports the store
        try:
            plan = plan_upload(self, upload_id, self._resorts, True, self.on_slope, restored)
        except CleanError as e:
            raise StoreError(409, e.code) from None
        except (OSError, EOFError, zlib.error, GpxError):
            raise StoreError(409, "no_original") from None
        if show is not None:
            if plan is None or plan.unsafe:
                raise StoreError(409, "cannot_put_back")
            first = plan.result["first"]
            times = [s + p[3] - first for s, part in zip(plan.result["starts"], plan.new_parts) for p in part]
            try:
                plan.new_edits = uncovered(plan.new_edits, plan.new_parts, times, show)
            except EditError:  # more cuts than a file can have
                raise StoreError(409, "cannot_put_back") from None
        self._db.execute("update uploads set restored=? where id=?",
                         (json.dumps(restored, separators=(",", ":")) if restored else None, upload_id))
        if plan is not None:
            replace_parts(self, plan)

    def backfill_numbers(self):
        """The numbers of the days stored before they were kept, from their originals: read without the lock, one at a time."""
        with self._lock:
            ids = [r[0] for r in self._db.execute("select id from uploads where cleaned is null")]
        filled = 0
        for upload_id in ids:
            try:
                with self._lock:
                    restored = self._restored(upload_id)
                numbers = compare(self._read_segments(upload_id), self._resorts, self.on_slope, restored)[0]["numbers"]
            except FileNotFoundError:
                continue
            except Exception as e:
                log.warning("numbers backfill: upload %s skipped (%s)", upload_id, type(e).__name__)
                continue
            with self._lock, self._db:
                filled += self._db.execute("update uploads set cleaned=? where id=? and cleaned is null",
                                           (json.dumps(numbers), upload_id)).rowcount
        return filled

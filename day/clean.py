"""Day cleaning for "add your day". The TypeScript port (frontend/src/day/clean.ts) must match it.

Input: segments of (lat, lon, ele, unix_time), each sorted by time without duplicate times.
All distances are haversine metres (R = 6371000), summed in plain sequential loops.

1. Jumps. Per segment keep `cur` (the points kept in the current piece), a counter `run` of jumps
   in a row and the list `pending` of those jumps. Take points in order from a stack of points to
   redo (last pushed first), then from the segment. A point p is a jump when dt <= 0, or
   distance(cur[-1], p) > MAX_SPEED_JUMP * dt, or |ele - cur[-1].ele| > MAX_VRATE * dt, with
   dt = p.time - cur[-1].time. A kept point is appended to cur and resets run and pending. A jump
   with run < 3 is dropped (dropped_jumps += 1, run += 1, appended to pending). A jump that
   arrives with run == 3 (the 4th in a row) is handled by the size of cur:
   - len(cur) > 1: the piece cur is closed; a new piece starts as cur = [p]; run = 0, pending = [].
   - len(cur) == 1 (a lone point that the next 4 points all jump from is a glitch, wherever it
     is, first point of the segment or after an earlier split): the lone point is discarded
     (dropped_jumps += 1) and the 3 pending jumps are un-counted (dropped_jumps -= 3). Then
     cur = [pending[0]], run = 0, pending = [], and pending[1], pending[2], p are pushed on the
     stack of points to redo (pending[1] taken first), so every one of them is checked against
     its predecessor by the same rule. Each restart discards a point for good, so it ends.
   dropped_jumps is the total of all points dropped or discarded this way.
2. Gap split. Split every segment where the time step is over GAP_S or the distance is over MAX_STEP_M
   (both strictly): what was skied or ridden in such a hole is not known. All pieces then
   give the day's first time (the lowest first-point time, for the season) and the day span (the
   highest last-point time minus the first time), pieces of 1 point included. Then pieces of
   fewer than 2 points are dropped, and the rest are ordered by their first time (stable).
3. Privacy trim. The day ends are up to 4 points: the raw first and the raw last point (lowest and
   highest time among ALL input points, before any filtering; the first one met in input order
   wins a tie; they can be glitches), and the surviving first and surviving last point (lowest
   and highest time among the points of the pieces that hold at least 2 points after steps 1
   and 2). On the pieces in order as one flat list of points:
   a. Along-track cut. D(i) is the along-track distance from the first point of the list: it adds
      the distance between consecutive points inside a piece and nothing across a piece boundary.
      total = D(last). Keep the points from the first index with D >= TRIM_M that is also TRIM_M or
      more in a straight line from both first ends (raw and surviving), to the last index with
      D <= total - TRIM_M that is as far from both last ends: a phone that lies still still
      collects metres, and those must not use up the cut. When no index is that far away (a day on
      one tiny hill) the distance along the track alone decides. None if there is no such pair.
      An open end is not cut: when both first ends (raw and surviving) are at a lift or on a slope,
      the first index is that of the first point; when both last ends are, the last index is that
      of the last point. on_slope says so of a point (day/slopes.py); with on_slope=None no end is
      open. Only the place counts, never "in a resort": a hotel in a ski village keeps its cut.
   b. Radius cut. The two points of an open end never count: the far lifts of a big resort are more
      than 5 km from its centre. Any other end counts only when it lies outside every resort:
      guess_resort([end], resorts) is None (the same 5 km rule the server uses to name a resort); with resorts=None every end
      counts. A day that starts and ends in a resort keeps its runs near the base, where it is
      the lift station and the road, not a home. Of the points kept, remove every one whose
      straight-line distance to any counted end is < TRIM_M, wherever it is on the track (a
      track that returns to a home or hotel outside every resort must not show it). A removed
      point splits its piece: the points before and after it go to different pieces. Pieces that
      become empty vanish.
4. Downhill. Per remaining piece, cum[i] = along-track distance. Window gradient (as the Rust
   renderer): j = lowest index with cum[i] - cum[j] <= GRAD_HALF_WINDOW_M; k = lowest index >= i
   with cum[k] - cum[i] >= GRAD_HALF_WINDOW_M (or the last index); span = cum[k] - cum[j];
   grad = (ele[k] - ele[j]) / span if span > 1 else 0 (negative is downhill). Speed: a = lowest
   index with t[a] >= t[i] - SPEED_WINDOW_S/2, b = highest index with t[b] <= t[i] + SPEED_WINDOW_S/2;
   when b == a (a recording with a point every 10 s or more) a = max(i - 1, 0) and b = min(i + 1, last index);
   speed = (cum[b] - cum[a]) / (t[b] - t[a]) if b > a else 0. A point is downhill when
   grad <= -DOWN_GRAD and MIN_SPEED <= speed <= MAX_SPEED.
5. Merge. Maximal runs of consecutive downhill points [s, e]. A run is merged into the previous
   one when cum[s] - cum[previous e] < MERGE_GAP_M (the points in between join it): a downhill
   stretch.
   Join. Stretches are then taken in order into joined runs. With b = last point of the joined
   run so far and c = first point of the next stretch, the stretch joins it (and the joined run
   goes on joining) when all of these hold:
   - cum[c] - cum[b] <= RISE_MAX_LEN_M and t[c] - t[b] <= RISE_MAX_S;
   - climb <= RISE_MAX_CLIMB_M, where climb is the highest rise from an earlier point to a later
     one among the points b..c;
   - climb <= RISE_FREE_CLIMB_M, or climb is at most both the drop of the joined run so far
     (ele of its first point - ele[b]) and the drop of the next stretch;
   - b..c is not lift-like. The test looks at the climb alone, so that skiing at either end of
     the gap does not count: b and c are first moved to the pair (lowest point so far, later
     point) with the largest height gain among the points b..c (on a tie the latest lowest
     point and the first highest one; no gain: not lift-like). Then, with
     length = cum[c] - cum[b], secs = t[c] - t[b], net = ele[c] - ele[b], v = length / secs
     (never lift-like when secs <= 0), it is lift-like when
     net >= CARPET_MIN_NET_M, secs >= CARPET_MIN_S and v < CARPET_MAX_SPEED (magic carpet), or
     net >= TOW_MIN_NET_M, secs >= TOW_MIN_S, TOW_MIN_SPEED <= v <= TOW_MAX_SPEED,
     length <= TOW_MAX_DETOUR * distance(b, c) and the standard deviation of the point-to-point
     speeds is <= TOW_MAX_SPEED_SPREAD times their mean (drag lift, chair: straight and steady;
     the first and last step are left out of the spread when there are more than two).
6. Part filter. For a joined run [s, e]: drop = ele[s] - ele[e], length = cum[e] - cum[s]. Keep
   it when drop >= MIN_PART_DROP_M and length >= MIN_PART_LEN_M.
7. Road rule. Among the speeds of the joined run's points take the nearest-rank 95th percentile
   (sorted ascending, index ceil(0.95 * m) - 1, in integers (95 * m + 99) // 100 - 1). A run
   is a road, left out ("road"), when p95 > ROAD_P95_SPEED and the gradient of its downhill
   stretches (their drops summed / their lengths summed; the joined run's own drop / length
   when those lengths sum to 0) is < ROAD_MAX_GRAD.
   Run-out. A kept run then goes on from its end e, point by point, while the point is before the
   next joined run's first point (or the piece's end), cum - cum[e] <= RUNOUT_MAX_M and
   MIN_SPEED <= speed <= MAX_SPEED. With low the lowest height seen since e (and cum_low where it
   was, the latest on a tie), over = ele - low - RUNOUT_GRAD * (cum - cum_low). Stop when over >
   RUNOUT_STOP_M; the new end is the last point with over <= RUNOUT_KEEP_M. The part's drop,
   length and points, and the lift / flat totals, use this final range.
8. Output. Each part's times become integer seconds since its first point, floor(t - t0 + 0.5).
   left_out (always in the order lifts, road, flat, jumps): "lifts" / "flat" when the total of
   point steps cum[i] - cum[i-1] over points outside kept parts is >= MIN_PART_LEN_M, taken with
   grad >= DOWN_GRAD (lifts) or otherwise (flat); "road" when step 7 left a part out; "jumps"
   when dropped_jumps > 0. season = season_of(day's first time).
9. Limits, in this order: no parts -> CleanError("no_skiing"); more than MAX_PARTS ->
   "too_many_parts"; day span > MAX_DAY_H hours -> "too_long".

Only here, not in the port: `restored` are the parts an editor put back (day/removed.py), as (from, to) in seconds from the
recording's first point. Their points are no jumps (step 1), and what step 3 leaves of them belongs to a run after step 7.
"""
import bisect
import math
from datetime import datetime, timezone
from typing import TypedDict

from .resorts import guess_resort

MAX_SPEED_JUMP = 55.0  # m/s
MAX_VRATE = 15.0  # m/s
JUMPS_BEFORE_SPLIT = 3
GAP_S = 300
MAX_STEP_M = 250.0  # a longer step is a hole in the recording (ski_renderer has the same)
GRAD_HALF_WINDOW_M = 15.0  # a 30 m window
SPEED_WINDOW_S = 20
DOWN_GRAD = 0.03
MIN_SPEED = 1.5
MAX_SPEED = 35.0
MERGE_GAP_M = 40.0
RISE_MAX_LEN_M = 600.0  # a rise or a flat no longer than this stays in the run
RISE_MAX_CLIMB_M = 25.0
RISE_MAX_S = 360
RISE_FREE_CLIMB_M = 5.0  # a higher climb needs as much descent on both sides
CARPET_MIN_NET_M = 12.0  # magic carpet: a slow, long climb
CARPET_MIN_S = 120
CARPET_MAX_SPEED = 2.5  # m/s
TOW_MIN_NET_M = 8.0  # short drag lift or chair: straight and steady
TOW_MIN_S = 40
TOW_MIN_SPEED = 1.5  # m/s
TOW_MAX_SPEED = 6.0  # m/s
TOW_MAX_DETOUR = 1.05  # track length over straight distance
TOW_MAX_SPEED_SPREAD = 0.35  # standard deviation over mean of the step speeds
RUNOUT_MAX_M = 600.0
RUNOUT_GRAD = 0.01
RUNOUT_STOP_M = 3.0
RUNOUT_KEEP_M = 1.0
MIN_PART_DROP_M = 30.0
MIN_PART_LEN_M = 150.0
ROAD_P95_SPEED = 25.0
ROAD_MAX_GRAD = 0.06
TRIM_M = 300.0
MAX_PARTS = 80
MAX_DAY_H = 20
EARTH_RADIUS = 6371000.0
SPAN_SLACK_S = 0.002  # a restored span is stored to the millisecond


class Part(TypedDict):
    points: list  # (lat, lon, ele, int seconds since the part's first point)
    drop: float
    length: float


class CleanResult(TypedDict):
    parts: list
    season: str
    dropped_jumps: int
    left_out: list  # codes from: lifts road flat jumps


class CleanError(Exception):
    """code: no_skiing | too_many_parts | too_long"""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def season_of(unix_time):
    """UTC time in [1 July Y, 1 July Y+1) gives 'Y-(Y+1)%100', e.g. '2025-26'."""
    d = datetime.fromtimestamp(unix_time, timezone.utc)
    y = d.year if d.month >= 7 else d.year - 1
    return "%d-%02d" % (y, (y + 1) % 100)


def _dist(a, b):
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    s1 = math.sin((p2 - p1) / 2)
    s2 = math.sin(math.radians(b[1] - a[1]) / 2)
    h = s1 * s1 + math.cos(p1) * math.cos(p2) * s2 * s2
    return 2 * EARTH_RADIUS * math.asin(min(1.0, math.sqrt(h)))


def _in_spans(t, spans):
    return any(a - SPAN_SLACK_S <= t <= b + SPAN_SLACK_S for a, b in spans)


def _remove_jumps(seg, forced=()):
    out, cur, run, dropped, pending = [], [seg[0]], 0, 0, []
    stack, pos = [], 1
    while stack or pos < len(seg):
        if stack:
            p = stack.pop()
        else:
            p = seg[pos]
            pos += 1
        q = cur[-1]
        dt = p[3] - q[3]
        bad = not _in_spans(p[3], forced) and (dt <= 0 or _dist(q, p) > MAX_SPEED_JUMP * dt or abs(p[2] - q[2]) > MAX_VRATE * dt)
        if not bad:
            cur.append(p)
            run = 0
            pending = []
        elif run < JUMPS_BEFORE_SPLIT:
            run += 1
            dropped += 1
            pending.append(p)
        elif len(cur) == 1:  # a lone glitch: forget it and re-check what followed
            dropped += 1 - len(pending)
            cur = [pending[0]]
            stack.extend([p, pending[2], pending[1]])
            run = 0
            pending = []
        else:
            out.append(cur)
            cur = [p]
            run = 0
            pending = []
    out.append(cur)
    return out, dropped


def _split_gaps(seg):
    out, cur = [], [seg[0]]
    for p in seg[1:]:
        if p[3] - cur[-1][3] > GAP_S or _dist(cur[-1], p) > MAX_STEP_M:
            out.append(cur)
            cur = []
        cur.append(p)
    out.append(cur)
    return out


def _analyse(pts):
    """cum distance, window gradient and window speed for every point of one piece."""
    n = len(pts)
    cum = [0.0] * n
    for i in range(1, n):
        cum[i] = cum[i - 1] + _dist(pts[i - 1], pts[i])
    grad, speed = [0.0] * n, [0.0] * n
    j = k = a = b = 0
    half = SPEED_WINDOW_S / 2
    for i in range(n):
        while cum[i] - cum[j] > GRAD_HALF_WINDOW_M:
            j += 1
        if k < i:
            k = i
        while k + 1 < n and cum[k] - cum[i] < GRAD_HALF_WINDOW_M:
            k += 1
        span = cum[k] - cum[j]
        grad[i] = (pts[k][2] - pts[j][2]) / span if span > 1.0 else 0.0
        while pts[a][3] < pts[i][3] - half:
            a += 1
        if b < i:
            b = i
        while b + 1 < n and pts[b + 1][3] <= pts[i][3] + half:
            b += 1
        lo, hi = (a, b) if b > a else (max(i - 1, 0), min(i + 1, n - 1))  # no other point so near in time: the neighbours
        speed[i] = (cum[hi] - cum[lo]) / (pts[hi][3] - pts[lo][3]) if hi > lo else 0.0
    return cum, grad, speed


def _p95(values):
    s = sorted(values)
    return s[(95 * len(s) + 99) // 100 - 1]


def lift_like(pts, cum, b, c):
    """Was the climb between points b and c ridden up on a lift?"""
    low, gain = b, 0.0
    for x in range(b, c + 1):
        if pts[x][2] <= pts[low][2]:
            low = x
        elif pts[x][2] - pts[low][2] > gain:
            gain, b, c = pts[x][2] - pts[low][2], low, x
    if gain <= 0:
        return False
    length, secs, net = cum[c] - cum[b], pts[c][3] - pts[b][3], pts[c][2] - pts[b][2]
    if secs <= 0:
        return False
    v = length / secs
    if net >= CARPET_MIN_NET_M and secs >= CARPET_MIN_S and v < CARPET_MAX_SPEED:
        return True
    if (net >= TOW_MIN_NET_M and secs >= TOW_MIN_S and TOW_MIN_SPEED <= v <= TOW_MAX_SPEED
            and length <= TOW_MAX_DETOUR * _dist(pts[b], pts[c])):
        steps = [(cum[x + 1] - cum[x]) / (pts[x + 1][3] - pts[x][3]) for x in range(b, c) if pts[x + 1][3] > pts[x][3]]
        if len(steps) > 2:
            steps = steps[1:-1]  # the first and last step may still be partly skied
        mean = var = 0.0
        for q in steps:
            mean += q
        mean /= len(steps)
        for q in steps:
            var += (q - mean) * (q - mean)
        return math.sqrt(var / len(steps)) <= TOW_MAX_SPEED_SPREAD * mean
    return False


def _joins(pts, cum, run, nxt):
    """Does the downhill stretch `nxt` = [s, e] go on the joined run `run` = [s, e]?"""
    b, c = run[1], nxt[0]
    if cum[c] - cum[b] > RISE_MAX_LEN_M or pts[c][3] - pts[b][3] > RISE_MAX_S:
        return False
    low, climb = pts[b][2], 0.0
    for x in range(b, c + 1):
        low = min(low, pts[x][2])
        climb = max(climb, pts[x][2] - low)
    if climb > RISE_MAX_CLIMB_M:
        return False
    if climb > RISE_FREE_CLIMB_M and climb > min(pts[run[0]][2] - pts[b][2], pts[c][2] - pts[nxt[1]][2]):
        return False
    return not lift_like(pts, cum, b, c)


def _runout(pts, cum, speed, end, limit):
    """The run's end after the flat it still glides over; points from `limit` on are not its own."""
    low, low_at = pts[end][2], end
    x = good = end
    while x + 1 < limit and cum[x + 1] - cum[end] <= RUNOUT_MAX_M and MIN_SPEED <= speed[x + 1] <= MAX_SPEED:
        x += 1
        if pts[x][2] <= low:
            low, low_at = pts[x][2], x
        over = pts[x][2] - low - RUNOUT_GRAD * (cum[x] - cum[low_at])
        if over > RUNOUT_STOP_M:
            break
        if over <= RUNOUT_KEEP_M:
            good = x
    return good


def _with_forced(pts, kept, forced):
    """The kept runs and the restored spans, joined where they share a point."""
    times = [p[3] for p in pts]
    ranges = list(kept)
    for a, b in forced:
        s, e = bisect.bisect_left(times, a - SPAN_SLACK_S), bisect.bisect_right(times, b + SPAN_SLACK_S) - 1
        if s < e:
            ranges.append([s, e])
    out = []
    for s, e in sorted(ranges):
        if out and s <= out[-1][1]:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out


def _piece_parts(pts, forced=(), trace=None):
    """Ski parts of one trimmed piece: (parts, road_left_out, lift_m, flat_m)."""
    n = len(pts)
    cum, grad, speed = _analyse(pts)
    down = [grad[i] <= -DOWN_GRAD and MIN_SPEED <= speed[i] <= MAX_SPEED for i in range(n)]
    stretches = []
    i = 0
    while i < n:
        if not down[i]:
            i += 1
            continue
        s = i
        while i + 1 < n and down[i + 1]:
            i += 1
        if stretches and cum[s] - cum[stretches[-1][1]] < MERGE_GAP_M:
            stretches[-1][1] = i
        else:
            stretches.append([s, i])
        i += 1
    runs = []  # joined runs: ([s, e], their downhill stretches)
    for st in stretches:
        if runs and _joins(pts, cum, runs[-1][0], st):
            runs[-1][0][1] = st[1]
            runs[-1][1].append(st)
        else:
            runs.append((list(st), [st]))
    parts, road, in_part = [], False, [False] * n
    kept, dropped = [], []  # [first, last] of the runs that stay; (first, last, why) of those that do not
    for k, ((s, e), downhill) in enumerate(runs):
        drop = pts[s][2] - pts[e][2]
        length = cum[e] - cum[s]
        if drop < MIN_PART_DROP_M or length < MIN_PART_LEN_M:
            dropped.append((s, e, "short"))
            continue
        if _p95(speed[s:e + 1]) > ROAD_P95_SPEED:
            down_drop = down_length = 0.0
            for a, b in downhill:
                down_drop += pts[a][2] - pts[b][2]
                down_length += cum[b] - cum[a]
            # stretches of one point each have no length: then the whole run's gradient counts
            if (down_drop / down_length if down_length > 0 else drop / length) < ROAD_MAX_GRAD:
                road = True
                dropped.append((s, e, "road"))
                continue
        kept.append([s, _runout(pts, cum, speed, e, runs[k + 1][0][0] if k + 1 < len(runs) else n)])
    if forced:
        kept = _with_forced(pts, kept, forced)
    if trace is not None:
        trace["pieces"].append((pts, cum, kept, dropped))
    for s, e in kept:
        drop = pts[s][2] - pts[e][2]
        length = cum[e] - cum[s]
        t0 = pts[s][3]
        parts.append({
            "points": [(p[0], p[1], p[2], int(math.floor(p[3] - t0 + 0.5))) for p in pts[s:e + 1]],
            "drop": drop,
            "length": length,
            "start": int(math.floor(t0)),
        })
        for x in range(s, e + 1):
            in_part[x] = True
    lift_m = flat_m = 0.0
    for x in range(1, n):
        if not in_part[x]:
            if grad[x] >= DOWN_GRAD:
                lift_m += cum[x] - cum[x - 1]
            else:
                flat_m += cum[x] - cum[x - 1]
    return parts, road, lift_m, flat_m


def clean_day(segments, resorts=None, on_slope=None, restored=(), trace=None):
    """`trace`, an empty dict, is filled with what day/removed.py needs to tell what was removed."""
    dropped = 0
    pieces = []
    day_first = day_last = None
    for seg in segments:
        for p in seg:
            if day_first is None or p[3] < day_first[3]:
                day_first = p
            if day_last is None or p[3] > day_last[3]:
                day_last = p
    forced = [(day_first[3] + a, day_first[3] + b) for a, b in restored] if day_first else []
    if trace is not None:
        trace.update(pieces=[], jumps=[], first=day_first[3] if day_first else 0.0)
    for seg in segments:
        if not seg:
            continue
        subs, d = _remove_jumps(seg, forced)
        dropped += d
        if trace is not None and d:
            trace["jumps"].append((seg, subs))
        for sub in subs:
            pieces.extend(_split_gaps(sub))
    if not pieces:
        raise CleanError("no_skiing")
    first_t = min(p[0][3] for p in pieces)
    span = max(p[-1][3] for p in pieces) - first_t
    pieces = [p for p in pieces if len(p) >= 2]
    if not pieces:
        raise CleanError("no_skiing")
    surv_first = surv_last = None
    for piece in pieces:
        for p in piece:
            if surv_first is None or p[3] < surv_first[3]:
                surv_first = p
            if surv_last is None or p[3] > surv_last[3]:
                surv_last = p
    first_ends, last_ends = [day_first, surv_first], [day_last, surv_last]
    # at a lift or on a slope there is no private place to hide
    open_first = on_slope is not None and all(on_slope(e) for e in first_ends)
    open_last = on_slope is not None and all(on_slope(e) for e in last_ends)
    ends = ([] if open_first else first_ends) + ([] if open_last else last_ends)
    if resorts:  # an end inside a resort is the lift station, not a private place
        ends = [e for e in ends if guess_resort([e], resorts) is None]
    pieces.sort(key=lambda p: p[0][3])

    # privacy trim: along-track distance over the whole day, nothing added across pieces
    dists, total = [], 0.0
    for piece in pieces:
        row = [total]
        for i in range(1, len(piece)):
            total += _dist(piece[i - 1], piece[i])
            row.append(total)
        dists.append(row)
    seq = [(pi, i) for pi, piece in enumerate(pieces) for i in range(len(piece))]
    inside = [x for x, (pi, i) in enumerate(seq) if dists[pi][i] >= TRIM_M]
    before = [x for x, (pi, i) in enumerate(seq) if dists[pi][i] <= total - TRIM_M]

    def away(x, from_ends):
        p = pieces[seq[x][0]][seq[x][1]]
        return all(_dist(p, e) >= TRIM_M for e in from_ends)
    start = next((x for x in inside if away(x, first_ends)), inside[0] if inside else -1)
    end = next((x for x in reversed(before) if away(x, last_ends)), before[-1] if before else -1)
    if open_first:
        start = 0
    if open_last:
        end = len(seq) - 1
    trimmed = []
    if start >= 0 and end >= start:
        cur, cur_pi = None, -1
        for pi, i in seq[start:end + 1]:
            p = pieces[pi][i]
            if any(_dist(p, e) < TRIM_M for e in ends):
                cur = None
                continue
            if cur is None or pi != cur_pi:
                cur, cur_pi = [], pi
                trimmed.append(cur)
            cur.append(p)

    if trace is not None:
        trace.update(total=total, private=sum(len(p) for p in trimmed) < len(seq), ends=ends)
    parts, road, lift_m, flat_m = [], False, 0.0, 0.0
    for piece in trimmed:
        ps, r, lm, fm = _piece_parts(piece, forced, trace)
        parts.extend(ps)
        road = road or r
        lift_m += lm
        flat_m += fm
    left_out = []
    if lift_m >= MIN_PART_LEN_M:
        left_out.append("lifts")
    if road:
        left_out.append("road")
    if flat_m >= MIN_PART_LEN_M:
        left_out.append("flat")
    if dropped > 0:
        left_out.append("jumps")

    if not parts:
        raise CleanError("no_skiing")
    if len(parts) > MAX_PARTS:
        raise CleanError("too_many_parts")
    if span > MAX_DAY_H * 3600:
        raise CleanError("too_long")
    starts = [part.pop("start") for part in parts]  # absolute (unix s); only fingerprinting uses them
    return {"parts": parts, "season": season_of(first_t), "dropped_jumps": dropped, "left_out": left_out,
            "start": starts[0], "starts": starts}

"""Waiting for a lift, a hut visit or another stop? Two ways of telling them apart in the recording of a ski day.

`rules`: a stay is a place not left by more than 35 m for a minute. At a lift station with a ride right after it, it is
a wait; ten minutes within 50 m of a hut are a visit; the rest is another stop.
`Model`: a hidden semi-Markov model over 15 s steps. Its states are skiing, riding, waiting, hut and other stop; it
knows how fast each moves and climbs, how near lifts and huts it is, how long it lasts and what follows it. It learns
from the rules' answers on other days: nobody labels, but it weighs all of it together where a rule has a hard limit.
"""
import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from day.clean import _dist, _remove_jumps  # noqa: E402
from day.gpx import parse_gpx  # noqa: E402
from day.slopes import SLOPES_FILE, UNIT, _numbers, cell_of  # noqa: E402

KINDS = ('ski', 'ride', 'lift', 'hut', 'other')  # lift: waiting for one
SKI, RIDE, LIFT, HUT, OTHER = range(5)
STAY_M, STAY_S = 35, 60
JOIN_S, JOIN_M = 60, 80  # a queue moves on: two stays this near are one
AT_STATION_M, RISE_M, RISE_S = 70, 20, 150
AT_HUT_M, HUT_S = 50, 600
STEP = 15
HOLE_S, HOLE_M = 300, 250  # a hole in the recording that ends elsewhere cuts the day; one that ends here is a stay


class Places:
    def __init__(self):
        head, _, self.body = SLOPES_FILE.read_bytes().partition(b'\n')
        self.cells, self.seen = json.loads(head)['cells'], {}
        with gzip.open(ROOT / 'tools/huts.tsv.gz', 'rt', encoding='utf-8') as f:
            rows = [line.rstrip('\n').split('\t') for line in f]
        self.names = [r[3] for r in rows if r[2] != 't']
        self.huts = np.array([(float(r[0]), float(r[1])) for r in rows if r[2] != 't'])

    def stations(self, lat, lon):
        cell = cell_of(lat, lon)
        if cell not in self.seen:
            out = []
            if cell in self.cells:
                at, size = self.cells[cell]
                numbers, last = _numbers(self.body[at:at + size]), [0, 0]
                for _ in range(next(numbers)):
                    for k in (0, 1):
                        d = next(numbers)
                        last[k] += d >> 1 if d & 1 == 0 else -(d + 1 >> 1)
                    out.append((last[0] * UNIT, last[1] * UNIT))
            self.seen[cell] = np.array(out).reshape(-1, 2)
        return self.seen[cell]

    @staticmethod
    def nearest(p, places):
        """(metres, index) of the nearest place."""
        if not len(places):
            return 9999.0, -1
        d = np.hypot(places[:, 0] - p[0], (places[:, 1] - p[1]) * math.cos(math.radians(p[0]))) * 111195
        i = int(d.argmin())
        return float(d[i]), i


def pieces(data):
    """The day as arrays (lat, lon, ele, time), cut at holes that end somewhere else."""
    pts = sorted((p for s in parse_gpx(data) if s for q in _remove_jumps(s)[0] for p in q), key=lambda p: p[3])
    out, cur = [], []
    for p in pts:
        if cur and p[3] <= cur[-1][3]:
            continue
        if cur and p[3] - cur[-1][3] > HOLE_S and _dist(cur[-1], p) > HOLE_M:
            out.append(cur)
            cur = []
        cur.append(p)
    return [np.array(p, float) for p in out + [cur] if len(p) > 1 and p[-1][3] - p[0][3] > 120]


def rules(a, places):
    """[(kind, from, to)] of one piece, in seconds."""
    stays, i = [], 0
    while i < len(a):
        y, x, n, j = a[i, 0], a[i, 1], 1, i
        while j + 1 < len(a) and _dist((y / n, x / n), a[j + 1]) <= STAY_M:
            j += 1
            y, x, n = y + a[j, 0], x + a[j, 1], n + 1
        if a[j, 3] - a[i, 3] >= STAY_S:
            here = (y / n, x / n)
            if stays and a[i, 3] - a[stays[-1][1], 3] <= JOIN_S and _dist(stays[-1][2], here) <= JOIN_M:
                stays[-1] = (stays[-1][0], j, here)
            else:
                stays.append((i, j, here))
            i = j + 1
        else:
            i += 1
    out = []
    for i, j, _ in stays:
        t = np.arange(a[i, 3], a[j, 3] + 1, STEP)  # where most of the time went: a joined stay may end beside the hut
        here = (np.median(np.interp(t, a[:, 3], a[:, 0])), np.median(np.interp(t, a[:, 3], a[:, 1])))
        rise = a[min(np.searchsorted(a[:, 3], a[j, 3] + RISE_S), len(a) - 1), 2] - a[j, 2]
        long = a[j, 3] - a[i, 3] >= HUT_S
        if long and places.nearest(here, places.huts)[0] <= AT_HUT_M:
            kind = HUT
        elif rise >= RISE_M and places.nearest(here, places.stations(*here))[0] <= AT_STATION_M:
            kind = LIFT
        else:
            kind = OTHER
        out.append((kind, a[i, 3], a[j, 3]))
    return out


BINS = np.array([15, 30, 50, 80, 150, 300])  # metres to the nearest lift station or hut
LONGEST = [160, 160, 200, 720, 720]  # steps


class Steps:
    """One piece in steps of 15 s."""

    def __init__(self, a, places):
        self.t = np.arange(a[0, 3], a[-1, 3], STEP)
        at = [np.interp(self.t, a[:, 3], a[:, k]) for k in range(3)]
        n, i = len(self.t), np.arange(len(self.t))
        lo, hi = np.maximum(i - 1, 0), np.minimum(i + 1, n - 1)
        secs = np.maximum((hi - lo) * STEP, STEP)
        k = np.cos(np.radians(at[0]))
        v = np.hypot(at[0][hi] - at[0][lo], (at[1][hi] - at[1][lo]) * k) * 111195 / secs
        self.motion = np.column_stack([np.log(v + .1), (at[2][hi] - at[2][lo]) / secs])
        near = [(places.nearest(p, places.stations(*p))[0], places.nearest(p, places.huts)[0]) for p in zip(at[0], at[1])]
        self.near = np.digitize(np.array(near), BINS)
        self.lat, self.lon = at[0], at[1]

    def labels(self, stays):
        """The rules' stays, and between them a ride where most of two minutes climb."""
        up = np.convolve(self.motion[:, 1] > .3, np.ones(9), 'same') >= 5
        out = np.where(up, RIDE, SKI)
        for kind, a, b in stays:
            out[(self.t >= a) & (self.t <= b)] = kind
        return out


def runs(labels):
    cut = np.flatnonzero(np.diff(labels)) + 1
    return [(int(labels[a]), a, b) for a, b in zip(np.r_[0, cut], np.r_[cut, len(labels)])]


class Model:
    MOTION, PLACE = .5, 1.0  # neighbouring steps say nearly the same: two count as one; a place counts once per stay

    def fit(self, days, rounds=1, map=map):
        """days: [(Steps, first labels)]. More rounds (it learns from its own answers too) made short stops into huts.
        map: a pool's map makes them faster."""
        steps, first = [s for s, _ in days], [y for _, y in days]
        labels = first
        self._learn(steps, first)
        for _ in range(rounds - 1):
            new = list(map(self.decode, steps))
            same = np.mean(np.concatenate(new) == np.concatenate(labels))
            labels = new
            # the first labels stay half of the lesson: without them the kinds of stops drift into each other
            self._learn(steps + steps, first + labels)
            if same > .999:
                break
        return self

    def _learn(self, steps, labels):
        x, y = np.concatenate([s.motion for s in steps]), np.concatenate(labels)
        self.mean, self.inv, self.det = [], [], []
        for k in range(5):
            own = x[y == k] if (y == k).sum() > 20 else x[y >= LIFT]
            cov = np.cov(own.T) + np.diag([.05, .01])
            self.mean.append(own.mean(0))
            self.inv.append(np.linalg.inv(cov))
            self.det.append(math.log(np.linalg.det(cov)))
        place, self.next = np.ones((5, 2, len(BINS) + 1)), np.ones((5, 5)) * .5
        lengths = [[] for _ in range(5)]
        for s, lab in zip(steps, labels):
            last = None
            for k, a, b in runs(lab):
                for w in (0, 1):
                    place[k, w] += np.bincount(s.near[a:b, w], minlength=len(BINS) + 1) / (b - a)
                lengths[k].append(math.log(b - a))
                if last is not None:
                    self.next[last, k] += 1
                last = k
        self.place = np.log(place / place.sum(2, keepdims=True))
        np.fill_diagonal(self.next, 0)
        self.next = np.log(self.next / self.next.sum(1, keepdims=True) + 1e-300)
        self.length = []
        for k in range(5):
            v = lengths[k] or [math.log(40)]
            m, sd = np.mean(v), max(np.std(v), .35)
            d = np.log(np.arange(1, LONGEST[k] + 1))
            p = -d - (d - m) ** 2 / (2 * sd * sd)
            self.length.append(p - np.log(np.exp(p).sum()))

    def decode(self, s):
        n = len(s.t)
        move, place = np.zeros((5, n + 1)), np.zeros((5, n + 1))
        for k in range(5):
            d = s.motion - self.mean[k]
            move[k, 1:] = np.cumsum(-.5 * (np.einsum('ij,jk,ik->i', d, self.inv[k], d) + self.det[k])) * self.MOTION
            place[k, 1:] = np.cumsum(self.place[k, 0, s.near[:, 0]] + self.place[k, 1, s.near[:, 1]])
        best, back = np.full((5, n + 1), -np.inf), {}
        enter = np.full((5, n + 1), -np.inf)  # the best score of a day that starts state k at step t
        enter[:, 0] = 0
        for t in range(1, n + 1):
            for k in range(5):
                d = np.arange(1, min(t, LONGEST[k]) + 1)
                score = (enter[k, t - d] + move[k, t] - move[k, t - d] + self.length[k][d - 1]
                         + self.PLACE * (place[k, t] - place[k, t - d]) / d)
                i = int(score.argmax())
                best[k, t], back[k, t] = score[i], t - int(d[i])
            for k in range(5):
                j = int((best[:, t] + self.next[:, k]).argmax())
                enter[k, t] = best[j, t] + self.next[j, k]
                back['from', k, t] = j
        out, t, k = np.zeros(n, int), n, int(best[:, n].argmax())
        while t > 0:
            a = back[k, t]
            out[a:t] = k
            if a > 0:
                k = back['from', k, a]
            t = a
        return out

    def stays(self, s):
        return [(k, s.t[a], s.t[b - 1] + STEP) for k, a, b in runs(self.decode(s)) if k >= LIFT]

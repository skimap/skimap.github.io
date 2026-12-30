"""The snow model: how soft or hard the snow of a slope is, from the weather until now.

One hidden number runs from hard to soft, a weighted sum of `inputs`; four cut points divide it into the five points of
the scale (an ordered logit). `train` starts from an older model and moves away from it as far as the answers say, and
gives every resort a small shift of its own. Plain Python: a few thousand answers take some seconds.
"""
import math

POINTS = 5  # icy, hard, perfect, heavy, slushy
HOURS_BACK = 73  # hours of weather needed before the moment asked about
CORRECTION_DAYS = 10  # after so many different days a resort's own correction counts by half
PRIOR_SD = 0.5  # how far a weight may easily move from where it started
CUT_SD = 1.0
SURE = 1.5  # standard errors away from zero before we say that a weight is known
FOG_M = 1000  # visibility below this is fog

# What the model sees, each brought to about 0..2. Kept answers hold these numbers: a change here needs a new start model
# (tools/snow_start.py) and the kept answers to be left out, so change LAYOUT too.
LAYOUT = 1
NAMES = ("frost", "warm", "thaw", "refrozen", "night", "clear", "sun", "sunwarm", "fresh", "older", "rain", "wind",
         "fog", "high", "steep", "hour")


def _sun(at, lat, lon):
    """(height, compass direction) of the sun in radians; good to about a degree."""
    days = at / 86400 - 10957.5  # since noon of 2000-01-01
    mean = math.radians(357.529 + 0.98560028 * days)
    long = math.radians(280.459 + 0.98564736 * days + 1.915 * math.sin(mean) + 0.020 * math.sin(2 * mean))
    tilt = math.radians(23.439)
    decl = math.asin(math.sin(tilt) * math.sin(long))
    right = math.atan2(math.cos(tilt) * math.sin(long), math.cos(long))
    angle = math.radians((280.46062 + 360.98564737 * days + lon) % 360) - right
    la = math.radians(lat)
    height = math.asin(math.sin(la) * math.sin(decl) + math.cos(la) * math.cos(decl) * math.cos(angle))
    way = math.atan2(-math.sin(angle), math.tan(decl) * math.cos(la) - math.sin(la) * math.cos(angle))
    return height, way


def _on_slope(direct, diffuse, sun, aspect, lean):
    """W/m2 that reach a slope leaning `lean` (radians) towards `aspect` (degrees, None: taken as flat)."""
    height, way = sun
    if height <= 0:
        return 0.0
    if aspect is None:
        return direct * math.sin(height) + diffuse
    meets = math.cos(lean) * math.sin(height) + math.sin(lean) * math.cos(height) * math.cos(way - math.radians(aspect))
    return direct * max(0.0, meets) + diffuse * (1 + math.cos(lean)) / 2


def inputs(weather, at, lat, lon, aspect=None, slope=None):
    """The numbers of NAMES at the time `at` (seconds since 1970), or None when the weather does not reach that far.
    `weather`: `start` (time of the first hour), `elev` (m) and `hours` (name: one value per hour, None where missing).
    `aspect`: the compass direction the slope falls to; `slope` in percent."""
    now = int((at - weather.start) // 3600)
    hours = weather.hours
    temp = hours["temperature_2m"]
    if now < HOURS_BACK or now >= len(temp) or any(t is None for t in temp[now - HOURS_BACK:now + 1]):
        return None

    def past(name, first, last=0):
        """The values from `first` to before `last` hours ago, the present hour included when last is 0; missing: 0."""
        return [v or 0.0 for v in hours[name][now - first + 1:now - last + 1]]

    snow = past("snowfall", 72)
    rain = [a + b for a, b in zip(past("rain", 72), past("showers", 72))]
    recent = past("temperature_2m", 72)
    wet = frost = cover = 0.0  # melt and rain, then the frost and the snow that came after them
    for t, r, s in zip(recent, rain, snow):
        if t > 0.5 or r > 0.1:
            wet += max(t, 0) + 5 * r
            frost = cover = 0.0
        else:
            frost += max(-t, 0)
            cover += s
    refrozen = min(1, wet / 25) * min(1, frost / 15) * max(0.0, 1 - cover / 10)

    lean = math.atan((slope if slope is not None else 25) / 100)
    clear = []
    for back in range(24):
        if _sun(at - back * 3600, lat, lon)[0] < 0:
            low, mid = hours["cloud_cover_low"][now - back] or 0, hours["cloud_cover_mid"][now - back] or 0
            clear.append(1 - max(low, mid) / 100)
    shine = sum(_on_slope(hours["direct_normal_irradiance"][now - b] or 0, hours["diffuse_radiation"][now - b] or 0,
                          _sun(at - b * 3600 - 1800, lat, lon), aspect, lean) for b in range(3)) / 3 / 500

    solar = at + lon * 240  # seconds of the sun's own clock
    midnight = now - int(solar % 86400 // 3600)
    foggy = 0
    for i in range(midnight - 18, midnight - 4):  # the day before, from 6 to 20
        seen = hours["visibility"][i]
        damp, low = hours["relative_humidity_2m"][i] or 0, hours["cloud_cover_low"][i] or 0
        foggy += seen < FOG_M if seen is not None else damp >= 97 and low >= 95

    t = temp[now]
    found = {
        "frost": min(2, max(-t, 0) / 10), "warm": min(2, max(t, 0) / 5),
        "thaw": min(2, sum(max(v, 0) for v in recent[-24:]) / 48), "refrozen": refrozen,
        "night": max(-1, min(2, -min(recent[-18:]) / 10)), "clear": sum(clear) / len(clear) if clear else 0,
        "sun": min(2, shine), "sunwarm": min(2, shine) * max(0, min(1.5, (t + 5) / 10)),
        "fresh": min(3, sum(snow[-24:]) / 10), "older": min(2, sum(snow[:-24]) / 20), "rain": min(3, sum(rain[-24:]) / 5),
        "wind": min(2, (hours["wind_speed_10m"][now] or 0) / 30), "fog": foggy / 7,
        "high": max(-2, min(2, (weather.elev - 1800) / 1000)),
        "steep": max(-1.5, min(2, ((slope if slope is not None else 25) - 25) / 15)),
        "hour": max(-2, min(2, (solar % 86400 / 3600 - 12) / 3)),
    }
    return [round(float(found[n]), 3) for n in NAMES]


def _below(v):
    """The logistic function."""
    return 1 / (1 + math.exp(-v)) if v > -500 else 0.0


def _score(model, x, resort=None):
    own = model["shifts"].get(resort) if resort else None
    return sum(w * v for w, v in zip(model["w"], x)) + (own[0] if own else 0.0)


def chances(model, x, resort=None):
    """How likely each point is."""
    s = _score(model, x, resort)
    edges = [0.0, *(_below(c - s) for c in model["cuts"]), 1.0]
    return [b - a for a, b in zip(edges, edges[1:])]


def predict(model, x, resort=None):
    """The point the hidden number falls into."""
    s = _score(model, x, resort)
    return sum(s > c for c in model["cuts"])


def loss(model, answers):
    """How surprised the model is by `answers` on average; less is better."""
    total = weights = 0.0
    for (x, point, _, resort, _), w in zip(answers, _shared(answers)):
        total -= w * math.log(max(chances(model, x, resort)[point], 1e-9))
        weights += w
    return total / weights if weights else 0.0


def _shared(answers):
    """The weight of each answer: those of one resort and day are alike, so together they weigh the root of their number."""
    many = {}
    for _, _, _, resort, day in answers:
        many[resort, day] = many.get((resort, day), 0) + 1
    return [w / math.sqrt(many[resort, day]) for _, _, w, resort, day in answers]


def _parts(cuts, s, point):
    """(chance of `point`, its log's slope by the hidden number, by the cut above, by the cut below)."""
    up = _below(cuts[point] - s) if point < POINTS - 1 else 1.0
    down = _below(cuts[point - 1] - s) if point else 0.0
    p = max(up - down, 1e-9)
    return p, up + down - 1, up * (1 - up) / p, -down * (1 - down) / p


def _solve(a, *rhs):
    """x of a x = b for each b, by elimination; `a` is symmetric and positive."""
    n = len(a)
    rows = [list(r) + [b[i] for b in rhs] for i, r in enumerate(a)]
    for i in range(n):
        best = max(range(i, n), key=lambda j: abs(rows[j][i]))
        rows[i], rows[best] = rows[best], rows[i]
        pivot = rows[i]
        for j in range(i + 1, n):
            f = rows[j][i] / pivot[i]
            if f:
                rows[j] = [u - f * v for u, v in zip(rows[j], pivot)]
    out = [[0.0] * n for _ in rhs]
    for k in range(len(rhs)):
        for i in reversed(range(n)):
            out[k][i] = (rows[i][n + k] - sum(rows[i][j] * out[k][j] for j in range(i + 1, n))) / rows[i][i]
    return out


def _fit(answers, weights, start, shifts, prior_sd, cut_sd):
    """Weights and cuts that explain the answers best, held near `start`: Newton's steps with the expected curvature."""
    n = len(NAMES)
    centre = [*start["w"], *start["cuts"]]
    hold = [1 / prior_sd ** 2] * n + [1 / cut_sd ** 2] * (POINTS - 1)
    offsets = [shifts.get(a[3], (0.0,))[0] for a in answers]

    def height(p):
        cuts = p[n:]
        if any(b - a < 0.05 for a, b in zip(cuts, cuts[1:])):
            return -math.inf
        got = -sum(h * (a - b) ** 2 for h, a, b in zip(hold, p, centre)) / 2
        for (x, point, *_), w, off in zip(answers, weights, offsets):
            s = off + sum(a * b for a, b in zip(p, x))
            got += w * math.log(_parts(cuts, s, point)[0])
        return got

    at, now = centre, height(centre)
    for _ in range(40):
        slope = [h * (b - a) for h, a, b in zip(hold, at, centre)]
        bend = [[hold[i] if i == j else 0.0 for j in range(n + POINTS - 1)] for i in range(n + POINTS - 1)]
        cuts = at[n:]
        for (x, point, *_), w, off in zip(answers, weights, offsets):
            s = off + sum(a * b for a, b in zip(at, x))
            both = [[0.0] * POINTS for _ in range(POINTS)]  # the hidden number, then the cuts
            for k in range(POINTS):
                p, by_s, by_up, by_down = _parts(cuts, s, k)
                turn = [(0, by_s)] + ([(k + 1, by_up)] if k < POINTS - 1 else []) + ([(k, by_down)] if k else [])
                for i, a in turn:
                    for j, b in turn:
                        both[i][j] += p * a * b
                if k == point:
                    for i, v in enumerate(x):
                        slope[i] += w * by_s * v
                    for j, a in turn[1:]:
                        slope[n + j - 1] += w * a
            for i, v in enumerate(x):
                if v:
                    f, row = w * both[0][0] * v, bend[i]
                    for j, u in enumerate(x):
                        row[j] += f * u
                    for k in range(1, POINTS):
                        d = w * both[0][k] * v
                        row[n + k - 1] += d
                        bend[n + k - 1][i] += d
            for i in range(1, POINTS):
                for j in range(1, POINTS):
                    bend[n + i - 1][n + j - 1] += w * both[i][j]
        (step,) = _solve(bend, slope)
        size = 1.0
        while size > 1e-4:
            there = [a + size * d for a, d in zip(at, step)]
            new = height(there)
            if new >= now:
                break
            size /= 2
        else:
            break
        gain, at, now = new - now, there, new
        if gain < 1e-6 * (1 + abs(now)):
            break
    units = [[float(i == j) for j in range(n + POINTS - 1)] for i in range(n)]
    spread = [math.sqrt(max(col[i], 0)) for i, col in enumerate(_solve(bend, *units))]
    return at[:n], at[n:], spread


def _shift(model, days):
    """The correction of one resort: `days` holds the (x, point, weight) of each of its days. Every day weighs 1."""
    base = [[(_score(model, x), point, w / sum(a[2] for a in day)) for x, point, w in day] for day in days]

    def known(s):
        return sum(p * by_s * by_s for p, by_s, _, _ in (_parts(model["cuts"], s, k) for k in range(POINTS)))

    own = 0.0
    hold = CORRECTION_DAYS * sum(w * known(s) for day in base for s, _, w in day) / len(base)
    for _ in range(30):
        slope = -hold * own + sum(w * _parts(model["cuts"], s + own, k)[1] for day in base for s, k, w in day)
        step = slope / (hold + sum(w * known(s + own) for day in base for s, _, w in day))
        own += max(-1.0, min(1.0, step))
        if abs(step) < 1e-6:
            break
    return own


def train(answers, start, prior_sd=PRIOR_SD, cut_sd=CUT_SD):
    """A new model from `answers`, each (inputs, point, weight, resort or None, day), beginning at `start`."""
    weights = _shared(answers)
    by_resort = {}
    for x, point, w, resort, day in answers:
        if resort:
            by_resort.setdefault(resort, {}).setdefault(day, []).append((x, point, w))
    shifts = {}
    for _ in range(2 if by_resort else 1):  # the corrections and the common weights each need the other
        w, cuts, sd = _fit(answers, weights, start, shifts, prior_sd, cut_sd)
        model = {"w": w, "cuts": cuts, "sd": sd, "shifts": {}}
        shifts = {r: [_shift(model, list(days.values())), len(days)] for r, days in by_resort.items()}
    return {"w": [round(v, 4) for v in w], "cuts": [round(v, 4) for v in cuts], "sd": [round(v, 4) for v in sd],
            "shifts": {r: [round(s, 4), n] for r, (s, n) in sorted(shifts.items())}}


def learned(model):
    """(name, -1 harder | 1 softer | 0 not sure yet) for every input."""
    return [(n, 0 if abs(w) < SURE * sd else 1 if w > 0 else -1) for n, w, sd in zip(NAMES, model["w"], model["sd"])]

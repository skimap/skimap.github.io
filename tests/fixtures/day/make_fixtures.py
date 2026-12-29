"""Deterministic generator for the shared "add your day" fixtures.

Writes `<name>.json` (read by the Python and the TypeScript tests) and the `<name>.gpx`
twin (GPX 1.1, UTC times) into this directory. No randomness: elevation noise is a
fixed sum of sines (never more than 1 m), sampling steps cycle through 2-5 s.

Run:  python tests/fixtures/day/make_fixtures.py
"""
import json
import math
import os
import sys
from calendar import timegm
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", ".."))
from day.slopes import encode_cell  # noqa: E402

LAT0, LON0 = 47.2, 12.7
M_PER_DEG = 6371000.0 * math.pi / 180.0
DT_CYCLE = (3, 2, 4, 5, 3, 2, 4, 3)
T0 = timegm((2026, 2, 1, 10, 0, 0))  # 1 Feb 2026 10:00 UTC, season 2025-26
FLAT = 1.3  # m/s, walking pace: below MIN_SPEED


def noise(i):
    return 0.6 * math.sin(i * 1.7) + 0.4 * math.sin(i * 0.37 + 1.0)  # |noise| <= 1


def track(legs, t0=T0, heading=35.0, start=(LAT0, LON0), ele0=2200.0, wiggle=20.0):
    """legs: (horizontal length m, drop m (negative = climb), speed m/s or (lo, hi))."""
    bounds, acc, ele = [], 0.0, ele0
    for length, drop, speed in legs:
        bounds.append((acc, acc + length, ele, ele - drop, speed))
        acc += length
        ele -= drop
    total = acc
    pts, s, t, x, y, i, li = [], 0.0, t0, 0.0, 0.0, 0, 0
    while True:
        while li < len(bounds) - 1 and s >= bounds[li][1]:
            li += 1
        a, b, e0, e1, sp = bounds[li]
        frac = min(1.0, max(0.0, (s - a) / (b - a)))
        ele_now = e0 + (e1 - e0) * frac + noise(i)
        lat = start[0] + y / M_PER_DEG
        lon = start[1] + x / (M_PER_DEG * math.cos(math.radians(start[0])))
        pts.append([round(lat, 6), round(lon, 6), round(ele_now, 1), t])
        if s >= total:
            break
        v = (sp[0] + (sp[1] - sp[0]) * (0.5 + 0.5 * math.sin(s / 500.0))) if isinstance(sp, tuple) else sp
        dt = DT_CYCLE[i % len(DT_CYCLE)]
        step = v * dt
        h = math.radians(heading + wiggle * math.sin(s / 300.0))
        x += step * math.sin(h)
        y += step * math.cos(h)
        s += step
        t += dt
        i += 1
    return pts


def thinned(pts, gaps):
    """The points at least so many seconds apart, the gaps taken in turn: a watch that saves its battery."""
    out = [pts[0]]
    for p in pts[1:]:
        if p[3] - out[-1][3] >= gaps[(len(out) - 1) % len(gaps)]:
            out.append(p)
    return out


def run_legs(length=2000.0, drop=400.0):
    return [(300.0, 0.0, FLAT), (length, drop, 12.0), (300.0, 0.0, FLAT)]


def many_runs(n):
    """n short runs joined by lifts, with 300 m of flat at both ends."""
    legs = [(300.0, 0.0, FLAT)]
    for k in range(n):
        legs.append((400.0, 80.0, 10.0))
        if k < n - 1:
            legs.append((400.0, -80.0, 3.0))
    legs.append((300.0, 0.0, FLAT))
    return track(legs)


def two_slopes(length, climb, speed, **kw):
    """Two 900 m slopes with a climb between them, the usual flat walk at both ends."""
    slope = (900.0, 180.0, 12.0)
    return track([(300.0, 0.0, FLAT), slope, (length, -climb, speed), slope, (300.0, 0.0, FLAT)], **kw)


def build():
    out = {}
    out["one_run"] = ([track(run_legs())], {"parts": 1, "drops": [386], "error": None})

    legs = [(300.0, 0.0, FLAT), (1500.0, 300.0, 12.0), (40.0, 0.0, FLAT), (1400.0, -400.0, 5.0),
            (40.0, 0.0, FLAT), (1800.0, 400.0, 12.0), (300.0, 0.0, FLAT)]
    out["lift_and_runs"] = ([track(legs)], {"parts": 2, "drops": [293, 395], "error": None})

    legs = [(12000.0, 600.0, (22.0, 30.0)), (8000.0, 0.0, (22.0, 30.0))]
    out["car_road"] = ([track(legs)], {"parts": 0, "drops": None, "error": "no_skiing"})

    pts = track(run_legs())
    mid = len(pts) // 2
    for k in (mid, mid + 1):
        pts[k][0] = round(pts[k][0] + 0.018, 6)  # about 2 km north
    out["gps_jump"] = ([pts], {"parts": 1, "drops": [386], "error": None, "dropped_jumps": 2})

    pts = track(run_legs(3000.0, 600.0))
    mid = len(pts) // 2
    for p in pts[mid:]:
        p[3] += 600  # ten minutes standing still
    out["gap_split"] = ([pts], {"parts": 2, "drops": [283, 294], "error": None})

    # the phone sleeps for four minutes on a cable car down: the next point is 2 km on and 400 m lower
    one = track(run_legs())
    two = track(run_legs(), t0=one[-1][3] + 240, start=(one[-1][0] - 0.018, one[-1][1]), ele0=one[-1][2] - 400.0)
    out["hole_in_recording"] = ([one + two], {"parts": 2, "drops": [393, 393], "error": None})

    # a house on the slope in a resort town: the phone lies there recording for ten minutes and its place wanders by
    # a few metres, then the skis go on at the door. `far_from_door` is where the first part may begin at the earliest.
    door = track([(2500.0, 500.0, 12.0), (300.0, 0.0, FLAT)])
    lying = [[round(door[0][0] + 5 * math.sin(i * 1.3) / M_PER_DEG, 6), round(door[0][1] + 5 * math.cos(i * 2.1) / M_PER_DEG, 6),
              door[0][2], T0 - 600 + 3 * i] for i in range(200)]
    out["door_in_resort"] = ([lying + door], {"parts": 1, "drops": [437], "error": None, "far_from_door": 300},
                             {"resorts": [["Fixture resort", LAT0, LON0]]})

    out["flat_walk"] = ([track([(3000.0, 0.0, FLAT)])], {"parts": 0, "drops": None, "error": "no_skiing"})

    day1 = track(run_legs())
    day2 = track(run_legs(), t0=T0 + 26 * 3600, start=(LAT0 + 0.05, LON0))
    out["two_days"] = ([day1 + day2], {"parts": 0, "drops": None, "error": "too_long"})

    # out and back on one straight line: run, lift back to the base, the same run again.
    # The day starts and ends at the base, so the lift and both runs pass within 300 m of it.
    out_run = [(300.0, 0.0, FLAT), (1500.0, 300.0, 12.0)]
    a = track(out_run, wiggle=0.0)
    b = track([(1800.0, -300.0, 5.0)], t0=a[-1][3] + 3, heading=215.0, start=(a[-1][0], a[-1][1]),
              ele0=a[-1][2], wiggle=0.0)
    c = track(out_run, t0=b[-1][3] + 3, start=(b[-1][0], b[-1][1]), ele0=b[-1][2], wiggle=0.0)
    out["loop_to_base"] = ([a + b + c], {"parts": 2, "drops": [241, 240], "error": None})

    # the same day with a GPS glitch 2 km away as the very first / the very last raw point
    base = a + b + c
    first = [round(base[0][0] + 0.018, 6), base[0][1], base[0][2], base[0][3] - 3]
    last = [round(base[-1][0] + 0.018, 6), base[-1][1], base[-1][2], base[-1][3] + 3]
    out["loop_glitch_start"] = ([[first] + base], {"parts": 2, "drops": [241, 240], "error": None, "dropped_jumps": 1})
    out["loop_glitch_end"] = ([base + [last]], {"parts": 2, "drops": [241, 240], "error": None, "dropped_jumps": 1})

    # a day at a resort: it starts and ends at the base (the resort's centre), two lifts up, two runs back
    # down to it. Both runs end within 300 m of the base, so the radius cut erases their last stretch
    # unless the base is a resort. `resorts` is what clean_day gets; `expect_plain` is the result without it.
    up1 = track([(1800.0, -300.0, 5.0)], wiggle=0.0)
    down1 = track([(1800.0, 300.0, 12.0)], t0=up1[-1][3] + 3, heading=215.0, start=(up1[-1][0], up1[-1][1]),
                  ele0=up1[-1][2], wiggle=0.0)
    up2 = track([(1800.0, -300.0, 5.0)], t0=down1[-1][3] + 3, start=(down1[-1][0], down1[-1][1]),
                ele0=down1[-1][2], wiggle=0.0)
    down2 = track([(1800.0, 300.0, 12.0)], t0=up2[-1][3] + 3, heading=215.0,
                  start=(up2[-1][0], up2[-1][1]), ele0=up2[-1][2], wiggle=0.0)
    out["resort_base"] = ([up1 + down1 + up2 + down2],
                          {"parts": 2, "drops": [300, 254], "error": None, "plain": {"parts": 2, "drops": [245, 242]}},
                          {"resorts": [["Base", up1[0][0], up1[0][1]]]})

    # the same day where the base is a lift station: nothing is cut. `slopes` is an encoded cell of day/slopes.bin.
    units = lambda p: (round(p[0] * 1e5), round(p[1] * 1e5))
    out["open_ends"] = ([up1 + down1 + up2 + down2], {"parts": 2, "drops": [300, 299], "error": None},
                        {"resorts": [["Base", up1[0][0], up1[0][1]]], "slopes": encode_cell([units(up1[0]), units(down2[-1])], []).hex()})

    # it starts on a slope and ends with a walk to a door in the resort, 100 m away: only that end is cut
    ski_in = track([(1500.0, 300.0, 12.0), (100.0, 0.0, FLAT)], wiggle=0.0)
    slope = [units(ski_in[0]), units(ski_in[len(ski_in) // 3])]
    out["open_start"] = ([ski_in], {"parts": 1, "drops": [257], "error": None},
                         {"resorts": [["Fixture resort", LAT0, LON0]], "slopes": encode_cell([], [slope]).hex()})

    # a short rise skied over stays in the run; a long climb, a magic carpet and a drag lift cut it
    out["rise_in_run"] = ([two_slopes(200.0, 15.0, 7.0)], {"parts": 1, "drops": [335], "error": None})
    out["long_climb"] = ([two_slopes(300.0, 40.0, 3.0)], {"parts": 2, "drops": [171, 179], "error": None})
    out["magic_carpet"] = ([two_slopes(250.0, 20.0, 1.1)], {"parts": 2, "drops": [170, 177], "error": None})
    out["drag_lift"] = ([two_slopes(200.0, 18.0, 2.5, wiggle=0.0)], {"parts": 2, "drops": [177, 177], "error": None})

    # the flat after a slope, still skied, belongs to the run
    legs = [(300.0, 0.0, FLAT), (1200.0, 240.0, 12.0), (400.0, 0.0, 6.0), (300.0, 0.0, FLAT)]
    out["run_out"] = ([track(legs)], {"parts": 1, "drops": [233], "lengths": [1600], "error": None})

    # a point every 12 s, then every 6 to 15 s: the two runs of lift_and_runs, the second one step shorter
    whole, expect = out["lift_and_runs"][0][0], {"parts": 2, "drops": [293, 371], "error": None}
    out["slow_recording"] = ([thinned(whole, [12])], expect)
    out["uneven_recording"] = ([thinned(whole, [12, 6, 15, 9, 14, 11])], expect)
    return out


def gpx_text(segments):
    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<gpx version="1.1" creator="siterkep fixtures" xmlns="http://www.topografix.com/GPX/1/1">',
             '<trk><name>fixture</name>']
    for seg in segments:
        lines.append("<trkseg>")
        for lat, lon, ele, t in seg:
            ts = datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            lines.append('<trkpt lat="%.6f" lon="%.6f"><ele>%.1f</ele><time>%s</time></trkpt>' % (lat, lon, ele, ts))
        lines.append("</trkseg>")
    lines += ["</trk>", "</gpx>", ""]
    return "\n".join(lines)


def main():
    for name, (segments, expect, *extra) in build().items():
        with open(os.path.join(HERE, name + ".json"), "w") as f:
            json.dump({"segments": segments, "expect": expect, **(extra[0] if extra else {})}, f, separators=(",", ":"))
            f.write("\n")
        with open(os.path.join(HERE, name + ".gpx"), "w") as f:
            f.write(gpx_text(segments))


if __name__ == "__main__":
    main()

"""Add your day: safe GPX parsing and the day-cleaning rules, pinned to the shared JSON fixtures."""
import importlib.util
import json
import math
import os
from calendar import timegm

import pytest

from day.clean import CleanError, clean_day, lift_like, season_of
from day.gpx import GpxError, parse_gpx
from day.resorts import load_resorts
from day.slopes import in_cell, load_slopes

FIXDIR = os.path.join(os.path.dirname(__file__), "fixtures", "day")
NAMES = sorted(f[:-5] for f in os.listdir(FIXDIR) if f.endswith(".json"))


def load(name):
    with open(os.path.join(FIXDIR, name + ".json")) as f:
        return json.load(f)


def haversine(a, b):
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2
    return 2 * 6371000.0 * math.asin(math.sqrt(h))


def generator():
    spec = importlib.util.spec_from_file_location("make_fixtures", os.path.join(FIXDIR, "make_fixtures.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def on_slope(fx):
    cell = bytes.fromhex(fx.get("slopes", ""))
    return (lambda p: in_cell(cell, p[0], p[1])) if cell else None


def run(name):
    fx = load(name)
    try:
        return fx["expect"], clean_day(fx["segments"], fx.get("resorts"), on_slope(fx)), None
    except CleanError as e:
        return fx["expect"], None, e.code


def clean_real(segments):
    """clean_day as the server calls it, for trying a real day by hand."""
    return clean_day(segments, load_resorts(), load_slopes())


def test_fixture_set_is_complete():
    assert set(NAMES) >= {"one_run", "lift_and_runs", "car_road", "gps_jump", "gap_split", "flat_walk", "two_days",
                          "resort_base", "rise_in_run", "long_climb", "magic_carpet", "drag_lift", "run_out",
                          "hole_in_recording", "door_in_resort", "open_ends", "open_start",
                          "slow_recording", "uneven_recording"}


@pytest.mark.parametrize("name", NAMES)
def test_fixture_expectations(name):
    expect, result, err = run(name)
    assert err == expect["error"]
    if expect["error"]:
        assert result is None
        return
    assert len(result["parts"]) == expect["parts"]
    for part, want in zip(result["parts"], expect["drops"]):
        assert abs(part["drop"] - want) <= 2
    for part, want in zip(result["parts"], expect.get("lengths", [])):
        assert abs(part["length"] - want) <= 60
    assert result["season"] == "2025-26"
    if "dropped_jumps" in expect:
        assert result["dropped_jumps"] == expect["dropped_jumps"]
    else:
        assert result["dropped_jumps"] == 0
    for part in result["parts"]:  # never a line over a hole in the recording
        assert all(haversine(a, b) <= 250 for a, b in zip(part["points"], part["points"][1:]))
    if "far_from_door" in expect:
        door = load(name)["segments"][0][0]
        assert min(haversine(p, door) for part in result["parts"] for p in part["points"]) >= expect["far_from_door"] - 10


def test_rise_goes_with_the_run():
    (part,) = clean_day(load("rise_in_run")["segments"])["parts"]
    ele = [p[2] for p in part["points"]]
    rise, low = 0.0, ele[0]
    for v in ele:
        low = min(low, v)
        rise = max(rise, v - low)
    assert rise >= 12  # the low point of the dip and the higher points after it are both there


def test_noise_on_a_lift_is_not_a_run():
    gen = generator()
    legs = [(300.0, 0.0, gen.FLAT)]
    for _ in range(15):  # 1500 m, 400 m up in all, a 2 m dip in every 100 m
        legs += [(70.0, -(400.0 / 15 + 2.0), 4.0), (30.0, 2.0, 4.0)]
    legs.append((300.0, 0.0, gen.FLAT))
    with pytest.raises(CleanError) as e:
        clean_day([gen.track(legs, wiggle=0.0)])
    assert e.value.code == "no_skiing"


def test_tow_reached_at_speed_is_a_lift():
    # one point a second, on a straight line north: 100 m down at 12 m/s, 200 m and 18 m up at 2.5, down again
    pts, cum, s, ele, t = [], [], 0.0, 2000.0, 0
    for seconds, v, rise in [(8, 12.0, -2.4), (80, 2.5, 0.225), (8, 12.0, -2.4)]:
        for _ in range(seconds):
            pts.append((47.2 + s / 111194.93, 12.7, ele, t))
            cum.append(s)
            s, ele, t = s + v, ele + rise, t + 1
    assert lift_like(pts, cum, 3, len(pts) - 4)  # from a point still on the slope to one on the next
    assert not lift_like(pts, cum, 0, 8)  # no climb at all


def line(legs):
    """One point a second on a straight line north, no noise; legs: (seconds, speed m/s, height step m)."""
    pts, s, ele = [], 0.0, 2000.0
    for seconds, v, step in legs:
        for _ in range(seconds):
            pts.append((47.2 + s / 111194.93, 12.7, ele, len(pts)))
            s, ele = s + v, ele + step
    return pts


def test_road_of_single_point_stretches():
    from day import clean

    # points 54 m apart at 27 m/s, 4 m down on every other step: no downhill stretch has any length
    pts = [(47.2 + 54 * i / 111194.93, 12.7, 2000.0 - 4 * (i // 2), 2 * i) for i in range(40)]
    parts, road, _, _ = clean._piece_parts(pts)
    assert parts == [] and road is True


@pytest.mark.parametrize("flat,parts", [(500, 1), (700, 2)])  # metres, both ridden in under 2 minutes
def test_flat_over_600_metres_splits(flat, parts):
    from day import clean

    slope = (75, 12.0, -2.4)
    assert len(clean._piece_parts(line([slope, (flat // 6, 6.0, 0.0), slope]))[0]) == parts


def test_run_out_stops_where_the_next_run_starts():
    from day import clean

    # 570 m of flat in over 6 minutes: two runs, and the first one's run-out can reach the second
    slope = (75, 12.0, -2.4)
    first, second = clean._piece_parts(line([slope, (375, 1.52, 0.0), slope]))[0]
    assert first["length"] > 1300  # it did run out over the flat
    assert first["points"][-1][0] < second["points"][0][0]


def test_road_rule_uses_the_downhill_only():
    gen = generator()
    # fast enough for a road; 8 % where it goes down, but the flat in the middle makes the whole 5 %
    down = (500.0, 40.0, 28.0)
    legs = [(300.0, 0.0, gen.FLAT), down, (400.0, 0.0, 28.0), down, (300.0, 0.0, gen.FLAT)]
    result = clean_day([gen.track(legs, wiggle=0.0)])
    (part,) = result["parts"]
    assert part["drop"] / part["length"] < 0.06
    assert "road" not in result["left_out"]


@pytest.mark.parametrize("speed,parts", [(1.0, 1), (0.25, 2)])  # 150 m in under 3 minutes, or in over 6
def test_break_over_six_minutes_splits(speed, parts):
    gen = generator()
    slope = (900.0, 180.0, 12.0)
    legs = [(300.0, 0.0, gen.FLAT), slope, (150.0, 0.0, speed), slope, (300.0, 0.0, gen.FLAT)]
    assert len(clean_day([gen.track(legs)])["parts"]) == parts


def test_gps_jump_points_are_not_in_the_part():
    fx = load("gps_jump")
    result = clean_day(fx["segments"])
    assert result["dropped_jumps"] == 2
    assert "jumps" in result["left_out"]
    clean_points = {(p[0], p[1]) for p in load("one_run")["segments"][0]}  # same track, without the glitch
    assert all((p[0], p[1]) in clean_points for p in result["parts"][0]["points"])


def test_car_road_is_left_out_by_the_road_rule():
    import day.clean as clean

    pts = [tuple(p) for p in load("car_road")["segments"][0]]
    parts, road, _, _ = clean._piece_parts(pts[5:-5])
    assert parts == [] and road is True


def test_lift_is_reported_left_out():
    result = clean_day(load("lift_and_runs")["segments"])
    assert "lifts" in result["left_out"]
    assert result["left_out"] == sorted(result["left_out"], key=["lifts", "road", "flat", "jumps"].index)


@pytest.mark.parametrize("name", NAMES)
def test_gpx_twin_parses_to_the_json_points(name):
    with open(os.path.join(FIXDIR, name + ".gpx"), "rb") as f:
        segs = parse_gpx(f.read())
    want = load(name)["segments"]
    assert [[list(p) for p in s] for s in segs] == [[list(p) for p in s] for s in want]


@pytest.mark.parametrize("name", NAMES)
def test_privacy_trim_and_relative_times(name):
    fx = load(name)
    if fx["expect"]["error"]:
        return
    flat = sorted((p for s in fx["segments"] for p in s), key=lambda p: p[3])
    first, last = flat[0], flat[-1]
    result = clean_day(fx["segments"])
    for part in result["parts"]:
        assert part["points"][0][3] == 0
        ts = [p[3] for p in part["points"]]
        assert all(isinstance(t, int) for t in ts) and ts == sorted(ts)
        assert max(ts) < 20 * 3600
        for p in part["points"]:
            assert haversine(p, first) >= 300
            assert haversine(p, last) >= 300


def test_season_boundaries():
    assert season_of(timegm((2025, 6, 30, 23, 59, 0))) == "2024-25"
    assert season_of(timegm((2025, 7, 1, 0, 0, 0))) == "2025-26"
    assert season_of(timegm((2026, 2, 1, 10, 0, 0))) == "2025-26"
    assert season_of(timegm((2099, 12, 31, 0, 0, 0))) == "2099-00"


def test_part_count_limit():
    gen = generator()
    assert len(clean_day([gen.many_runs(80)])["parts"]) == 80
    with pytest.raises(CleanError) as e:
        clean_day([gen.many_runs(81)])
    assert e.value.code == "too_many_parts"


def test_empty_input_is_no_skiing():
    with pytest.raises(CleanError) as e:
        clean_day([])
    assert e.value.code == "no_skiing"


# ---- parser ---------------------------------------------------------------------------

def gpx(body, ns="http://www.topografix.com/GPX/1/1"):
    return ('<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" xmlns="%s">%s</gpx>' % (ns, body)).encode()


def pt(lat=47.2, lon=12.7, ele=2000, time="2026-02-01T10:00:00Z"):
    t = "<time>%s</time>" % time if time else ""
    return '<trkpt lat="%s" lon="%s"><ele>%s</ele>%s</trkpt>' % (lat, lon, ele, t)


def code_of(data):
    with pytest.raises(GpxError) as e:
        parse_gpx(data)
    return e.value.code


def test_billion_laughs():
    lol = ('<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY a "aaaaaaaaaa">'
           '<!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]>'
           '<gpx><trk><trkseg><trkpt lat="1" lon="1"><name>&c;</name></trkpt></trkseg></trk></gpx>')
    assert code_of(lol.encode()) == "doctype"


def test_doctype_with_file_url():
    data = b'<?xml version="1.0"?><!DOCTYPE gpx SYSTEM "file:///etc/passwd"><gpx><trk/></gpx>'
    assert code_of(data) == "doctype"
    assert code_of(data.replace(b"DOCTYPE", b"doctype")) == "doctype"


def test_external_entity():
    data = (b'<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'
            b'<gpx><metadata><name>&xxe;</name></metadata></gpx>')
    assert code_of(data) == "doctype"
    # an entity reference with no DOCTYPE is just malformed XML
    assert code_of(b"<gpx><metadata><name>&xxe;</name></metadata></gpx>") == "not_gpx"


def test_too_large():
    assert code_of(b" " * (6 * 1024 * 1024)) == "too_large"
    assert code_of(b" " * (5 * 1024 * 1024 + 1)) == "too_large"


def test_too_many_points():
    body = "<trk><trkseg>" + '<trkpt lat="1" lon="2"/>' * 200_001 + "</trkseg></trk>"
    data = gpx(body)
    assert len(data) <= 5 * 1024 * 1024
    assert code_of(data) == "too_many_points"


def test_too_many_segments():
    one = "<trkseg>" + pt() + "</trkseg>"
    assert code_of(gpx("<trk>" + one * 51 + "</trk>")) == "too_many_segments"
    assert len(parse_gpx(gpx("<trk>" + one * 50 + "</trk>"))) == 50


@pytest.mark.parametrize("lat,lon,ele", [("nan", "12", "1"), ("95", "12", "1"), ("47", "181", "1"), ("inf", "12", "1"),
                                          ("abc", "12", "1"), ("47", "12", "9001"), ("47", "12", "-501"), ("47", "12", "nan")])
def test_bad_point(lat, lon, ele):
    assert code_of(gpx("<trk><trkseg>" + pt(lat, lon, ele) + "</trkseg></trk>")) == "bad_point"


def test_a_few_points_without_a_height_are_dropped_and_many_refused():
    def day(missing):
        pts = "".join('<trkpt lat="47.3" lon="12.7">%s<time>2026-02-01T10:00:%02dZ</time></trkpt>'
                      % ("" if i in missing else "<ele>2000</ele>", i) for i in range(40))
        return gpx("<trk><trkseg>" + pts + "</trkseg></trk>")
    assert [len(s) for s in parse_gpx(day({3, 7}))] == [38]
    assert code_of(day({3, 7, 9})) == "bad_point"


def test_missing_coordinate_attribute_is_bad_point():
    assert code_of(gpx("<trk><trkseg><trkpt lat=\"47\"><ele>1</ele><time>2026-02-01T10:00:00Z</time></trkpt></trkseg></trk>")) == "bad_point"


def test_invalid_utf8():
    assert code_of(b'<gpx><name>\xff\xfe\x80</name></gpx>') == "not_gpx"


def test_html_and_other_files():
    assert code_of(b"<html><body>hello</body></html>") == "not_gpx"
    assert code_of(b"<!DOCTYPE html><html><body>hello</body></html>") == "doctype"
    assert code_of(b"") == "not_gpx"
    assert code_of(b"just text") == "not_gpx"
    assert code_of(b"<kml><Document/></kml>") == "not_gpx"
    assert code_of(b"<a>" * 100_000) == "not_gpx"


def test_no_time():
    body = "<trk><trkseg>" + pt(time=None) + pt(time=None) + "</trkseg></trk>"
    assert code_of(gpx(body)) == "no_time"
    assert code_of(gpx("<trk><trkseg>" + pt(time="yesterday") + "</trkseg></trk>")) == "no_time"


def test_segment_without_time_is_skipped_when_another_is_usable():
    good = "<trkseg>" + pt(time="2026-02-01T10:00:00Z") + pt(47.3, time="2026-02-01T10:00:03Z") + "</trkseg>"
    bad = "<trkseg>" + pt(time="2026-02-01T10:00:00Z") + pt(time=None) + "</trkseg>"
    segs = parse_gpx(gpx("<trk>" + bad + good + "</trk>"))
    assert len(segs) == 1 and len(segs[0]) == 2


def test_sorted_and_deduplicated():
    body = ("<trk><trkseg>" + pt(47.3, time="2026-02-01T10:00:06Z") + pt(47.1, time="2026-02-01T10:00:00Z")
            + pt(47.9, time="2026-02-01T10:00:00Z") + pt(47.2, time="2026-02-01T10:00:03Z") + "</trkseg></trk>")
    (seg,) = parse_gpx(gpx(body))
    assert [p[3] - seg[0][3] for p in seg] == [0, 3, 6]
    assert seg[0][0] == 47.1  # the first of two duplicates is kept


def test_time_formats():
    z = timegm((2026, 2, 1, 10, 0, 0))
    for text, want in [("2026-02-01T10:00:00Z", z), ("2026-02-01T10:00:00.250Z", z + 0.25),
                       ("2026-02-01T12:00:00+02:00", z), ("2026-02-01T05:30:00-0430", z), ("2026-02-01T10:00:00", z)]:
        (seg,) = parse_gpx(gpx("<trk><trkseg>" + pt(time=text) + "</trkseg></trk>"))
        assert seg[0][3] == want, text


def test_namespaces_gpx10_and_none():
    body = "<trk><trkseg>" + pt() + "</trkseg></trk>"
    for ns in ["http://www.topografix.com/GPX/1/0", "http://www.topografix.com/GPX/1/1", ""]:
        assert len(parse_gpx(gpx(body, ns))[0]) == 1


def test_only_track_points_are_read():
    body = ('<metadata><name>Secret ski day</name><author><email>a@b.c</email></author></metadata>'
            '<wpt lat="47.0" lon="12.0"><name>home</name><time>2026-02-01T09:00:00Z</time><ele>1</ele></wpt>'
            '<rte><name>r</name><rtept lat="46" lon="11"><ele>1</ele><time>2026-02-01T09:00:00Z</time></rtept></rte>'
            '<trk><name>day</name><extensions><x>1</x></extensions><trkseg>'
            '<trkpt lat="47.2" lon="12.7"><ele>2000.5</ele><time>2026-02-01T10:00:00Z</time><name>n</name>'
            '<extensions><hr>150</hr></extensions></trkpt>'
            '<trkpt lat="47.2001" lon="12.7001"><ele>2000.0</ele><time>2026-02-01T10:00:03Z</time></trkpt>'
            '</trkseg></trk>')
    (seg,) = parse_gpx(gpx(body))
    assert len(seg) == 2
    assert seg[0] == (47.2, 12.7, 2000.5, float(timegm((2026, 2, 1, 10, 0, 0))))


def test_loop_to_base_keeps_nothing_within_trim_of_start_or_end():
    fx = load("loop_to_base")
    flat = sorted((p for s in fx["segments"] for p in s), key=lambda p: p[3])
    first, last = flat[0], flat[-1]
    result = clean_day(fx["segments"])
    assert len(result["parts"]) == 2
    assert "lifts" in result["left_out"]
    for part in result["parts"]:
        for p in part["points"]:
            assert haversine(p, first) >= 300
            assert haversine(p, last) >= 300


def test_day_ends_are_the_raw_first_and_last_points():
    # a glitch as the very last raw point is dropped as a jump but still counts as the day's end:
    # the cut near the real end is then the along-track one only, and the part is unchanged
    fx = load("one_run")
    seg = [list(p) for p in fx["segments"][0]]
    glitch = [seg[-1][0] + 0.018, seg[-1][1], seg[-1][2], seg[-1][3] + 3]
    result = clean_day([seg + [glitch]])
    assert result["dropped_jumps"] == 1
    assert [p for p in result["parts"][0]["points"]] == clean_day([seg])["parts"][0]["points"]


@pytest.mark.parametrize("name", ["loop_glitch_start", "loop_glitch_end"])
def test_glitch_at_day_end_does_not_unprotect_the_real_ends(name):
    base = load("loop_to_base")["segments"][0]
    real_first, real_last = base[0], base[-1]
    result = clean_day(load(name)["segments"])
    assert len(result["parts"]) == 2
    for part in result["parts"]:
        for p in part["points"]:
            assert haversine(p, real_first) >= 300
            assert haversine(p, real_last) >= 300


def _north(p, d=0.018):
    return [round(p[0] + d, 6), p[1], p[2], p[3]]


def test_lone_first_glitch_and_a_teleport_after_it():
    # raw: G (2 km north, first), p1, Q (2 km south of the track), p3, p4, p5 ...
    seg = [list(p) for p in load("one_run")["segments"][0]]
    g = _north(seg[0])
    g[3] -= 3
    q = _north(seg[2], -0.018)
    day = [g, seg[1], q] + seg[3:]
    result = clean_day([day])
    assert result["dropped_jumps"] == 2  # G and Q
    assert "jumps" in result["left_out"]
    assert all(p[0] > 47.15 for part in result["parts"] for p in part["points"])
    got = {(p[0], p[1]) for part in result["parts"] for p in part["points"]}
    assert (q[0], q[1]) not in got and (g[0], g[1]) not in got


def test_lone_glitch_after_a_split_is_dropped_wherever_it_is():
    # four glitch points in the middle of a run: the 4th starts a lone piece, the real track
    # that follows jumps away from it four times, so it is discarded as well
    seg = [list(p) for p in load("one_run")["segments"][0]]
    mid = len(seg) // 2
    for k in range(mid, mid + 4):
        seg[k] = _north(seg[k])
    result = clean_day([seg])
    assert result["dropped_jumps"] == 4
    assert len(result["parts"]) == 2
    glitches = {(seg[k][0], seg[k][1]) for k in range(mid, mid + 4)}
    assert not glitches & {(p[0], p[1]) for part in result["parts"] for p in part["points"]}


def test_span_and_season_use_every_piece():
    from day import clean

    seg = [list(p) for p in load("one_run")["segments"][0]]
    # a lone point 21 h later is its own 1-point piece: it still counts for the day span
    far = [seg[-1][0], seg[-1][1], seg[-1][2], seg[-1][3] + 21 * 3600]
    with pytest.raises(CleanError) as e:
        clean_day([seg, [far]])
    assert e.value.code == "too_long"
    assert clean.season_of(seg[0][3]) == "2025-26"


HOSTILE_TIMES = [
    "0001-01-01T00:00:00+23:59", "9999-12-31T23:59:59-23:59", "1989-12-31T23:59:59Z", "2101-01-01T00:00:00Z",
    "2026-02-01T10:00:00+24:00", "2026-02-01T10:00:00+15:00", "2026-02-01T10:00:00+01:60",
    "２０２６-02-01T10:00:00Z", "2026-02-01T10:00:00+٠١:٠٠",
]


@pytest.mark.parametrize("text", HOSTILE_TIMES)
def test_hostile_times_are_a_no_time_error(text):
    with pytest.raises(GpxError) as e:
        parse_gpx(gpx("<trk><trkseg>" + pt(time=text) + "</trkseg></trk>"))
    assert e.value.code == "no_time"


def test_time_range_edges_are_accepted():
    for text in ["1990-01-01T00:00:00Z", "2100-12-31T23:59:59Z", "2026-02-01T10:00:00+14:00",
                 "2026-02-01T10:00:00-12:00"]:
        (seg,) = parse_gpx(gpx("<trk><trkseg>" + pt(time=text) + "</trkseg></trk>"))
        season_of(seg[0][3])  # must not raise


def test_too_many_elements_is_refused_before_parsing():
    body = b"<gpx>" + b"<a/>" * 700_000 + b"</gpx>"
    assert len(body) < 5 * 1024 * 1024
    with pytest.raises(GpxError) as e:
        parse_gpx(body)
    assert e.value.code == "too_many_points"


def test_realistic_five_megabyte_gpx_still_parses():
    ext = "<extensions><TrackPointExtension><hr>150</hr><cad>3</cad></TrackPointExtension></extensions>"
    p = '<trkpt lat="47.2" lon="12.7"><ele>2000.5</ele><time>2026-02-01T10:00:00Z</time>' + ext + '</trkpt>'
    body = gpx("<trk><trkseg>" + p * (5 * 1024 * 1024 // len(p) - 2) + "</trkseg></trk>")
    assert 4.5e6 < len(body) <= 5 * 1024 * 1024
    assert body.count(b"<") < 600_000
    assert parse_gpx(body)


def test_peak_memory_of_the_worst_allowed_body_is_bounded():
    import subprocess
    import sys
    code = ("import resource\nfrom day.gpx import parse_gpx, MAX_ELEMENTS\n"
            "b=b'<gpx>'+b'<a/>'*(MAX_ELEMENTS-10)+b'</gpx>'\n"
            "base=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss\n"
            "try: parse_gpx(b)\nexcept Exception: pass\n"
            "print((resource.getrusage(resource.RUSAGE_SELF).ru_maxrss-base)//1024)\n")
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True,
                         cwd=os.path.dirname(os.path.dirname(__file__)))
    assert int(out.stdout) < 70  # MB above baseline, so two at once stay well under 256 MB


_SHAPES = {
    "attributes": "b'<gpx>' + b'<a b=\"\"/>' * 540000 + b'</gpx>'",
    "many_attributes_in_one_element": "b'<gpx><a ' + b' '.join(b'b%d=\"\"' % i for i in range(420000)) + b'/></gpx>'",
    "distinct_tag_names": "b'<gpx>' + b''.join(b'<t%d/>' % i for i in range(520000)) + b'</gpx>'",
    "distinct_prefixed_names": "b'<gpx xmlns:p=\"u\">' + b''.join(b'<p:t%d/>' % i for i in range(440000)) + b'</gpx>'",
    "long_text": "b'<gpx><a>' + b'x' * (5 * 1024 * 1024 - 100) + b'</a></gpx>'",
    "inside_one_point": ("b'<gpx><trk><trkseg><trkpt lat=\"1\" lon=\"1\"><ele>1</ele>' + b'<e b=\"\"/>' * 500000"
                         " + b'</trkpt></trkseg></trk></gpx>'"),
}


@pytest.mark.parametrize("shape", sorted(_SHAPES))
def test_two_concurrent_parses_of_any_5mb_shape_stay_under_budget(shape):
    """RSS sampled while two threads parse the same hostile body (the server runs 2 parses at once)."""
    import subprocess
    import sys
    code = f"""
import gc, threading, time
from day.gpx import parse_gpx
b = {_SHAPES[shape]}
assert len(b) <= 5 * 1024 * 1024
def rss(): return int(open('/proc/self/statm').read().split()[1]) * 4096 / 1048576
gc.collect()
base = rss(); peak = [base]; stop = []
def sample():
    while not stop:
        peak[0] = max(peak[0], rss()); time.sleep(0.003)
def run():
    try: parse_gpx(b)
    except Exception: pass
s = threading.Thread(target=sample); s.start()
ts = [threading.Thread(target=run) for _ in range(2)]
[t.start() for t in ts]; [t.join() for t in ts]
stop.append(1); s.join()
print(int(peak[0] - base))
"""
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True,
                         cwd=os.path.dirname(os.path.dirname(__file__)))
    assert int(out.stdout) < 150, (shape, out.stdout)  # MB above the body itself; the service has 256 MB


def test_realistic_gpx_with_attributes_everywhere_is_accepted():
    p = ('<trkpt lat="47.2" lon="12.7" a="1" b="2"><ele>2000.5</ele><time>2026-02-01T10:00:00Z</time>'
         '<extensions><x:y xmlns:x="u" k="v">1</x:y></extensions></trkpt>')
    pts = "".join(p.replace("2026-02-01T10:00:00Z", "2026-02-01T10:%02d:%02dZ" % (i // 60 % 60, i % 60)) for i in range(3000))
    (seg,) = parse_gpx(gpx("<trk><trkseg>" + pts + "</trkseg></trk>"))
    assert len(seg) == 3000


def test_deep_nesting_and_misplaced_points():
    assert code_of(gpx("<a>" * 100 + "</a>" * 100)) == "not_gpx"
    body = ('<wpt lat="47" lon="12"><ele>1</ele><time>2026-02-01T10:00:00Z</time></wpt><trk><trkseg><x>'
            '<trkpt lat="47" lon="12"><ele>1</ele><time>2026-02-01T10:00:00Z</time></trkpt></x></trkseg></trk>')
    assert code_of(gpx(body)) == "not_gpx"  # points not directly in a trkseg are not read
    nested = ('<trk><trkseg><trkpt lat="47" lon="12"><extensions><ele>9999</ele></extensions><ele>5</ele>'
              '<time>2026-02-01T10:00:00Z</time></trkpt></trkseg></trk>')
    assert parse_gpx(gpx(nested))[0][0][2] == 5.0  # only direct ele children count


def test_result_names_the_first_ski_part_start():
    fx = load("one_run")
    result = clean_day(fx["segments"])
    start = result["start"]
    assert isinstance(start, int) and 946684800 < start < 4102444800  # 2000..2100
    first = result["parts"][0]["points"][0]
    raw = [p for seg in fx["segments"] for p in seg if (p[0], p[1]) == (first[0], first[1])]
    assert raw and start == int(raw[0][3])


def test_a_day_that_starts_and_ends_at_a_resort_base_keeps_its_base_runs():
    fx = load("resort_base")
    plain = clean_day(fx["segments"])
    kept = clean_day(fx["segments"], fx["resorts"])
    base = fx["segments"][0][0]
    near = lambda res: sum(1 for part in res["parts"] for p in part["points"] if haversine(p, base) < 300)
    assert near(plain) == 0  # today's result: the base is erased, wherever the track passes it
    assert near(kept) > 0
    assert [round(p["drop"]) for p in plain["parts"]] == fx["expect"]["plain"]["drops"]
    assert len(kept["parts"]) == fx["expect"]["parts"]
    assert sum(p["length"] for p in kept["parts"]) > sum(p["length"] for p in plain["parts"]) + 350
    assert clean_day(fx["segments"], None)["parts"] == plain["parts"]
    assert clean_day(fx["segments"], [])["parts"] == plain["parts"]


def test_an_end_outside_every_resort_is_still_erased_by_radius():
    fx = load("resort_base")
    elsewhere = [["Elsewhere", 46.0, 10.0]]  # far from the track: its ends are outside every resort
    got = clean_day(fx["segments"], elsewhere)
    plain = clean_day(fx["segments"])
    assert got["parts"] == plain["parts"]
    base = fx["segments"][0][0]
    assert all(haversine(p, base) >= 300 for part in got["parts"] for p in part["points"])


def test_only_the_end_at_a_lift_or_on_a_slope_is_left_whole():
    fx = load("open_start")
    (open_,), (cut,) = (clean_day(fx["segments"], fx["resorts"], s)["parts"] for s in (on_slope(fx), None))
    assert open_["points"][0][:3] == tuple(fx["segments"][0][0][:3])
    assert open_["points"][-1][:3] == cut["points"][-1][:3]
    assert haversine(open_["points"][-1], fx["segments"][0][-1]) >= 299  # the door at the other end stays hidden


def test_an_end_is_cut_when_only_its_raw_or_its_surviving_point_is_at_a_lift():
    fx = load("open_start")
    seg = fx["segments"][0]
    glitch = [seg[0][0] + 0.018, seg[0][1], seg[0][2], seg[0][3] - 3]
    got = clean_day([[glitch] + seg], fx["resorts"], on_slope(fx))
    assert got["parts"] == clean_day([seg], fx["resorts"])["parts"]


def test_an_end_at_a_lift_far_from_every_resort_centre_is_left_whole():
    fx = load("open_ends")
    far = [["Elsewhere", 46.0, 10.0]]  # the far lifts of a big resort are over 5 km from its centre
    whole = clean_day(fx["segments"], fx["resorts"], on_slope(fx))["parts"]
    assert clean_day(fx["segments"], far, on_slope(fx))["parts"] == whole
    assert clean_day(fx["segments"], None, on_slope(fx))["parts"] == whole


def test_a_door_outside_every_resort_keeps_its_circle_when_the_other_end_is_at_a_lift():
    fx = load("open_start")
    seg = fx["segments"][0]
    (part,) = clean_day([seg], [], on_slope(fx))["parts"]
    assert part["points"][0][:3] == tuple(seg[0][:3])
    assert all(haversine(p, seg[-1]) >= 300 for p in part["points"])


def test_a_circle_stays_when_only_one_point_of_the_end_is_at_a_lift():
    fx = load("open_start")
    seg = fx["segments"][0]
    glitch = [seg[0][0] + 0.018, seg[0][1], seg[0][2], seg[0][3] - 3]
    parts = clean_day([[glitch] + seg], [], on_slope(fx))["parts"]
    assert all(haversine(p, seg[0]) >= 300 for part in parts for p in part["points"])

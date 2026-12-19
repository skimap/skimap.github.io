import json
import math

from shapely.geometry import Point, Polygon, mapping

from tools.surface.decisions import (Decision, Outcome, apply_to_features, apply_to_stats, load_decisions,
                                     low_confidence, match_decisions, merge_status, overlap, studio_segments)
from tools.tilemath import load_config

CFG = load_config()['surface']
LAT0, LON0 = 47.0, 10.0
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 111320.0


def sq(dx, dy=0.0, size=100.0):
    """A square of size metres whose corner sits dx, dy metres from the origin, as lon/lat."""
    pts = [(dx, dy), (dx + size, dy), (dx + size, dy + size), (dx, dy + size)]
    return Polygon([(LON0 + x / KX, LAT0 + y / KY) for x, y in pts])


def dec(id_, shape, accept=False, hide=False, run=None, signed=None, grade=None):
    return Decision(id_, shape, accept, hide, run, signed, grade)


def feat(id_, shape=None):
    return {'type': 'Feature', 'geometry': mapping(shape or sq(0)), 'properties': {'id': id_, 'r': 0}}


def test_overlap_of_identical_and_half_shifted_squares():
    iou, share = overlap(sq(0), sq(0))
    assert abs(iou - 1) < 1e-6 and abs(share - 1) < 1e-6
    iou, share = overlap(sq(0), sq(50))
    assert abs(iou - 1 / 3) < 0.01 and abs(share - 0.5) < 0.01


def test_same_place_applies_and_accepts():
    out = match_decisions([dec("d", sq(0), accept=True)], {"s": sq(0)}, CFG)
    assert out.status["d"] == {"seg": "s", "score": 1.0, "status": "applied"} and out.accepted == {"s"}


def test_drift_and_lost():
    assert match_decisions([dec("d", sq(0), grade=2)], {"s": sq(30)}, CFG).status["d"]["status"] == "drift"  # IoU 0.54
    out = match_decisions([dec("d", sq(0), grade=2)], {"s": sq(30)}, CFG)
    assert out.edits["s"].grade == 2 and out.accepted == set()
    assert match_decisions([dec("d", sq(0), accept=True)], {"s": sq(500)}, CFG).status["d"] == \
        {"seg": None, "score": 0.0, "status": "lost"}


def test_lost_keeps_the_best_score_and_applies_nothing():
    out = match_decisions([dec("d", sq(0), grade=2)], {"s": sq(60)}, CFG)  # IoU 0.25
    assert out.status["d"] == {"seg": None, "score": 0.25, "status": "lost"} and out.edits == {}


def test_hide_covers_rebuilt_segments_mostly_on_hidden_ground():
    out = match_decisions([dec("h", sq(0), hide=True)], {"a": sq(50), "b": sq(70)}, CFG)
    assert out.hidden == {"a"} and out.status["h"]["status"] == "applied"   # a: half inside, b: 30% inside
    assert out.status["h"]["seg"] == "a"


def test_hide_on_empty_ground_is_lost():
    out = match_decisions([dec("h", sq(0), hide=True)], {"a": sq(500)}, CFG)
    assert out.hidden == set() and out.status["h"]["status"] == "lost" and out.status["h"]["seg"] is None


def test_two_decisions_on_one_segment_the_better_overlap_wins():
    out = match_decisions([dec("far", sq(10), grade=1), dec("near", sq(0), grade=3)], {"s": sq(0)}, CFG)
    assert out.edits["s"].id == "near"
    assert out.status["near"]["status"] == "applied" and out.status["near"]["score"] == 1.0
    assert out.status["far"] == {"seg": None, "score": 0.82, "status": "lost"}  # edits not applied: look again


def test_the_displaced_decision_is_lost_whichever_comes_first():
    out = match_decisions([dec("near", sq(0), grade=3), dec("far", sq(10), grade=1)], {"s": sq(0)}, CFG)
    assert out.edits["s"].id == "near" and out.status["far"]["status"] == "lost" and out.status["far"]["seg"] is None


def test_merge_status_keeps_the_higher_score():
    into = {"d": {"seg": None, "score": 0.0, "status": "lost"}}
    merge_status(into, {"d": {"seg": "s", "score": 0.9, "status": "applied"}, "e": {"seg": "t", "score": 0.6, "status": "drift"}})
    merge_status(into, {"d": {"seg": None, "score": 0.1, "status": "lost"}})
    assert into["d"]["seg"] == "s" and into["e"]["status"] == "drift"


def test_apply_to_stats_and_features():
    stats = {"s": {"avg": 30.0, "run": None, "signed": None, "measured": 1, "verdict": None, "steps": 0},
             "h": {"avg": 10.0}}
    out = Outcome(hidden={"h"}, edits={"s": dec("d", sq(0), run="Piste 4", signed=0, grade=1)}, accepted=set(), status={})
    gone = apply_to_stats(stats, out)
    assert set(stats) == {"s"} and set(gone) == {"h"}
    assert (stats["s"]["run"], stats["s"]["signed"], stats["s"]["measured"], stats["s"]["verdict"], stats["s"]["steps"]) == \
        ("Piste 4", 0, 1, "steeper", 1)
    feats = apply_to_features([feat("s"), feat("h")], out)
    assert [f["properties"]["id"] for f in feats] == ["s"] and feats[0]["properties"]["g"] == 1


def test_a_grade_edit_alone_recomputes_the_verdict_and_unsigned_gives_none():
    stats = {"s": {"avg": 30.0, "run": None, "signed": None, "measured": 1, "verdict": "within", "steps": 0}}
    out = Outcome(hidden=set(), edits={"s": dec("d", sq(0), grade=2)}, accepted=set(), status={})
    apply_to_stats(stats, out)
    assert stats["s"]["measured"] == 2 and stats["s"]["verdict"] is None and stats["s"]["steps"] == 0
    assert stats["s"]["run"] is None


def test_low_confidence():
    assert low_confidence({"passes": 2, "rough": False, "run": "x"}, CFG)
    assert low_confidence({"passes": 5, "rough": True, "run": "x"}, CFG)
    assert low_confidence({"passes": 5, "rough": False, "run": None}, CFG)
    assert not low_confidence({"passes": 5, "rough": False, "run": "x"}, CFG)


def test_load_decisions_skips_bad_entries(tmp_path):
    good = {"id": "a", "shape": mapping(sq(0)), "accept": True, "hide": False, "run": "Piste 1", "signed": 1, "grade": 2}
    entries = [good,
               {**good, "id": "b", "shape": mapping(Point(10, 47))},
               {k: v for k, v in good.items() if k != "id"},
               "nonsense"]
    f = tmp_path / "decisions.json"
    f.write_text(json.dumps(entries))
    got = load_decisions(f)
    assert [d.id for d in got] == ["a"]
    assert got[0].accept is True and got[0].hide is False and got[0].run == "Piste 1" and (got[0].signed, got[0].grade) == (1, 2)
    assert load_decisions(tmp_path / "missing.json") == [] and load_decisions(None) == []


def test_load_decisions_makes_shapes_valid(tmp_path):
    bowtie = {"type": "Polygon", "coordinates": [[[10, 47], [10.001, 47.001], [10.001, 47], [10, 47.001], [10, 47]]]}
    f = tmp_path / "decisions.json"
    f.write_text(json.dumps([{"id": "x", "shape": bowtie, "accept": False, "hide": True, "run": None, "signed": None, "grade": None}]))
    (d,) = load_decisions(f)
    assert d.shape.is_valid and d.hide


def test_studio_segments_carry_hidden_shape_and_stats():
    stats = {"s": {"passes": 5, "rough": False, "run": "x", "c": [LON0, LAT0]}}
    gone = {"h": {"passes": 1, "rough": False, "run": None, "c": [LON0, LAT0]}}
    out = studio_segments([feat("s"), feat("h", sq(200))], stats, gone, [("Testburg", LAT0, LON0)], CFG)
    assert out["s"]["hidden"] is False and out["s"]["low"] is False and out["s"]["resort"] == "Testburg"
    assert "stats" not in out["s"]
    assert out["h"]["hidden"] is True and out["h"]["low"] is True and out["h"]["stats"] == gone["h"]
    ring = out["h"]["shape"]["coordinates"][0]
    assert all(round(v, 6) == v for pt in ring for v in pt)


def bowtie(dx):
    pts = [(dx, 0), (dx + 100, 100), (dx + 100, 0), (dx, 100), (dx, 0)]
    return Polygon([(LON0 + x / KX, LAT0 + y / KY) for x, y in pts])


def test_a_self_intersecting_segment_does_not_fail_the_match():
    assert not bowtie(0).is_valid
    out = match_decisions([dec("d", sq(0), grade=2)], {"bad": bowtie(0), "good": sq(0)}, CFG)
    assert out.status["d"]["seg"] == "good" and out.status["d"]["status"] == "applied"
    hide = match_decisions([dec("h", sq(0), hide=True)], {"bad": bowtie(0)}, CFG)
    assert hide.status["h"]["status"] in ("applied", "lost")  # returned, did not raise


def test_a_candidate_that_raises_scores_zero(monkeypatch):
    from shapely.errors import GEOSException
    from tools.surface import decisions as dm
    real = dm.overlap

    def flaky(a, b):
        if a.equals(sq(500)):
            raise GEOSException("TopologyException")
        return real(a, b)

    monkeypatch.setattr(dm, "overlap", flaky)
    out = match_decisions([dec("d", sq(500), grade=2)], {"s": sq(500)}, CFG)
    assert out.status["d"] == {"seg": None, "score": 0.0, "status": "lost"}
    out = match_decisions([dec("h", sq(500), hide=True)], {"s": sq(500)}, CFG)
    assert out.hidden == set() and out.status["h"]["status"] == "lost"

"""The stops of experiments/stays, on a made-up day around made-up places."""
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'experiments' / 'stays'))
import stays  # noqa: E402

M = 1 / 111195  # degrees of latitude in a metre


class Made:
    """A lift station at 0 m and a hut at 1000 m along the slope."""
    huts = np.array([(47 + 1000 * M, 13.0)])
    nearest = staticmethod(stays.Places.nearest)

    def stations(self, lat, lon):
        return np.array([(47.0, 13.0)])


def day(*legs):
    """legs: (seconds, metres along at the end, height at the end), a point every 5 s"""
    out, t, y, z = [(47.0, 13.0, 1000.0, 0.0)], 0, 0, 1000
    for secs, to, up in legs:
        for i in range(5, secs + 1, 5):
            f = i / secs
            out.append((47 + (y + (to - y) * f) * M, 13.0, z + (up - z) * f, t + i))
        t, y, z = t + secs, to, up
    return np.array(out, float)


RIDE = (300, 1500, 1400)


@pytest.mark.parametrize('legs, kind', [
    ([(180, 0, 1000), RIDE], stays.LIFT),
    ([(180, 0, 1000), (300, -1500, 800)], stays.OTHER),  # at a station, but no ride after it
    ([(120, 1000, 1200), (900, 1000, 1200), (120, 0, 1000)], stays.HUT),
    ([(120, 1000, 1200), (300, 1000, 1200), (120, 0, 1000)], stays.OTHER),  # too short for a hut
])
def test_rules(legs, kind):
    assert [k for k, _, _ in stays.rules(day(*legs), Made())] == [kind]


def test_a_joined_stay_counts_where_most_of_it_was():
    # 20 minutes at the hut, then a few steps away to put the skis on
    a = day((120, 1000, 1200), (1200, 1000, 1200), (20, 1070, 1200), (90, 1070, 1200), (120, 0, 1000))
    assert [k for k, _, _ in stays.rules(a, Made())] == [stays.HUT]


def test_the_model_learns_the_kinds_from_the_rules():
    legs = [(180, 0, 1000), RIDE, (120, 1000, 1200), (1500, 1000, 1200), (150, 0, 1000)]
    a = day(*(legs * 3))
    steps, found = stays.Steps(a, Made()), stays.rules(a, Made())
    model = stays.Model().fit([(steps, steps.labels(found))])
    kinds = {k for k, t0, t1 in model.stays(steps) if t1 - t0 >= 60}
    assert {stays.LIFT, stays.HUT} <= kinds

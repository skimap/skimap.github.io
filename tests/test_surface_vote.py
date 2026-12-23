"""Cuts voted on over random halves of the passes (junction experiment E8)."""
from types import SimpleNamespace

import numpy as np

from tests.test_surface_segments import CFG, ribbon
from tools.surface import segments
from tools.surface.cuts import Profiles, vote_cuts
from tools.surface.passes import pass_profiles, read_passes
from tools.surface.segments import cut_segments
from tools.tilemath import load_config

VOTE = load_config()['surface']


def profiles(levels, passes=12, noise=0.02, seed=1):
    """Per-pass steepness over len(levels) bins of 20 m, level ground across."""
    rng = np.random.default_rng(seed)
    steep = np.asarray(levels, float) + rng.normal(0, noise, (passes, len(levels)))
    return Profiles(steep, np.zeros_like(steep), len(levels) * 20.0)


def test_the_vote_is_off_in_the_settings():
    assert VOTE['vote'] is False


def test_the_same_seed_gives_the_same_answer():
    p = profiles([.15] * 10 + [.3] * 20, noise=0.2)
    assert vote_cuts(p, VOTE, 7) == vote_cuts(p, VOTE, 7)


def test_a_clear_step_gets_nearly_every_round():
    got = vote_cuts(profiles([.15] * 10 + [.3] * 20), VOTE, 3)
    assert [b for b, _ in got] == [10] and got[0][1] >= 0.95


def test_noise_gives_no_cut():
    for seed in range(5):
        assert vote_cuts(profiles([.2] * 30, noise=0.1, seed=seed), VOTE, seed) == []


def test_under_six_passes_there_is_no_vote():
    p = profiles([.15] * 10 + [.3] * 20, passes=5)
    assert vote_cuts(p, VOTE, 3) is None
    empty = np.full((4, 30), np.nan)  # passes that measure nothing here do not count
    q = Profiles(np.vstack([p.steep, empty]), np.vstack([p.tilt, empty]), p.length_m)
    assert vote_cuts(q, VOTE, 3) is None


def test_voted_cuts_keep_the_minimum_length():
    p = profiles([.1] * 6 + [.3] * 7 + [.1] * 6 + [.3] * 7, noise=0.15)
    got = [0, *(b for b, _ in vote_cuts(p, dict(VOTE, vote_new=0.05), 2))]
    assert len(got) > 1
    assert all(b - a >= 6 for a, b in zip(got, got[1:])) and 520 - 20 * got[-1] >= 120


def test_a_pass_profile_reads_only_the_passes_along_the_line():
    south = np.stack([np.zeros(61), np.linspace(300, 0, 61)], axis=1)
    xy = np.concatenate([south, south[::-1]])  # one pass down, one against the line
    al = np.tile(np.linspace(0, 300, 61), 2)
    z = 2000 - np.r_[0.2 * al[:61], 0.1 * al[61:]]
    a = SimpleNamespace(xy=xy, along=al, t=al, pass_id=np.repeat([1, 2], 61))
    q = read_passes(a, SimpleNamespace(z=z, reliable=np.ones(122, bool)))
    s = SimpleNamespace(x0=-15.0, y0=-3.0, cell=3.0)
    rr, cc = np.divmod(np.arange(102 * 10), 10)
    line = np.array([[0.0, 300.0], [0.0, 0.0]])
    steep, tilt = pass_profiles(q, s, rr, cc, np.full(len(rr), 0.05), line, 15, 300.0, CFG)
    assert steep.shape == tilt.shape == (1, 15)
    assert np.allclose(steep, 0.2, atol=0.01) and np.allclose(tilt, 0.05)  # the line is read every metre
    flipped = pass_profiles(q, s, rr, cc, np.where(rr > 50, 0.1, 0.0), line, 15, 300.0, CFG, backwards=True)[1]
    assert flipped[0, 0] == 0.0 and flipped[0, -1] == 0.1  # bin 0 is the line's far end


def test_the_switch_votes_on_the_segments(monkeypatch):
    answers = []

    def spy(*args):
        answers.append(vote_cuts(*args))
        return answers[-1]

    monkeypatch.setattr(segments, 'vote_cuts', spy)
    a, c, s, sh = ribbon(((0, 0.12), (300, 0.3)))
    seen = dict(CFG, vote=True, vote_min_passes=3)
    segs, _ = cut_segments(a, c, s, sh, seen)
    assert len(segs) == 2 and abs(segs[0].length_m - 300) <= 40
    assert [[b for b, _ in got] for got in answers] == [[15]]  # the step, voted
    a, c, s, sh = ribbon(((0, 0.12), (300, 0.3)))
    answers.clear()
    plain, _ = cut_segments(a, c, s, sh, CFG)
    assert answers == []  # off: no vote
    a, c, s, sh = ribbon(((0, 0.12), (300, 0.3)))
    few, _ = cut_segments(a, c, s, sh, dict(CFG, vote=True))  # three passes: the plain cuts
    assert answers == [None] and [g.length_m for g in few] == [g.length_m for g in plain]


def test_a_kept_cut_stays_with_fewer_votes():
    p = profiles([.15] * 10 + [.3] * 20)
    strict = dict(VOTE, vote_new=1.1)
    assert vote_cuts(p, strict, 3) == []
    assert [b for b, _ in vote_cuts(p, strict, 3, [11])] == [10]  # one bin off
    assert vote_cuts(p, strict, 3, [13]) == []
    assert vote_cuts(p, dict(strict, vote_keep=1.1), 3, [10]) == []

import numpy as np

from tools.surface.area import Area
from tools.surface.correct import correct_heights
from tools.tilemath import load_config

CFG = load_config()['surface']
STEP = 14.0


def truth_z(y):
    return 2000 - 0.2 * y


def make_pass(pid, x, length=600.0, y0=0.0):
    n = int(length // STEP) + 1
    y = y0 - np.arange(n) * STEP
    return pid, np.full(n, x), y


def build(passes, mutate=None):
    """passes: list of (pid, x array, y array). mutate(pid, along, z) -> z."""
    xs, ys, zs, pids, alongs = [], [], [], [], []
    for pid, x, y in passes:
        xy = np.stack([x, y], axis=1)
        along = np.r_[0.0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
        z = np.round(truth_z(y) / 2.7) * 2.7
        if mutate is not None:
            z = mutate(pid, along, z)
        xs.append(xy)
        zs.append(z)
        pids.append(np.full(len(y), pid))
        alongs.append(along)
    xy = np.concatenate(xs)
    n = len(xy)
    heading = np.tile([0.0, -1.0], (n, 1))
    a = Area('t', 12.0, 47.0, xy, np.concatenate(zs), np.full(n, np.nan),
             np.concatenate(pids).astype(np.int64), heading, np.concatenate(alongs))
    truth = truth_z(xy[:, 1])
    return a, truth


def fixture(mutate=None, extra=()):
    offs = np.linspace(-8, 8, 10)
    passes = [make_pass(k, offs[k]) for k in range(10)]
    passes += list(extra)
    return build(passes, mutate)


def median_abs(v):
    return float(np.median(np.abs(v)))


def test_a_pass_925_m_low_is_put_back():
    a, truth = fixture(lambda pid, al, z: z - 925 if pid == 3 else z)
    c = correct_heights(a, CFG)
    assert abs(c.offset[3] + 925) < 1.5 and c.reliable[a.pass_id == 3].all()
    assert c.residual_m < 1.5


def test_drift_within_a_pass_is_removed():
    a, truth = fixture(lambda pid, al, z: z + 0.03 * al if pid == 4 else z)
    c = correct_heights(a, CFG)
    m = a.pass_id == 4
    assert median_abs(c.z[m] - truth[m]) < 1.5


def test_majority_sets_the_level():
    def mut(pid, al, z):
        if pid == 3:
            return z - 925
        if pid == 4:
            return z + 0.03 * al
        return z
    a, truth = fixture(mut)
    raw = a.z.copy()
    c = correct_heights(a, CFG)
    m = ~np.isin(a.pass_id, [3, 4])
    assert median_abs(c.z[m] - raw[m]) < 0.5


def test_noisy_pass_is_unreliable():
    rng = np.random.default_rng(7)
    noise = {}

    def mut(pid, al, z):
        return z + rng.uniform(-30, 30, len(z)) if pid == 5 else z
    a, truth = fixture(mut)
    c = correct_heights(a, CFG)
    assert not c.reliable[a.pass_id == 5].any() and c.reliable[a.pass_id != 5].all()


def test_short_pass_gets_offset_only():
    short = make_pass(10, 0.5, length=120.0, y0=-200.0)
    a, truth = fixture(lambda pid, al, z: z + 0.04 * al + 20 if pid == 10 else z, extra=[short])
    c = correct_heights(a, CFG)
    m = a.pass_id == 10
    assert m.sum() >= 8
    d = a.z[m] - c.z[m]
    assert np.ptp(d) < 0.01


def test_accumulated_drift_is_capped():
    a, truth = fixture(lambda pid, al, z: z + 0.2 * al if pid == 4 else z)
    c = correct_heights(a, CFG)
    m = a.pass_id == 4
    slope = np.polyfit(a.along[m], a.z[m] - c.z[m], 1)[0]
    assert abs(slope) <= CFG['drift_max_m_per_m'] + 1e-6


def test_level_is_median_of_pass_corrections_not_of_points():
    offs = [-30, -10, 10, 30]
    shorts = [make_pass(k, offs[k] / 4, length=120.0, y0=-200.0) for k in range(4)]
    long_pass = make_pass(9, 0.0, length=600.0, y0=0.0)
    a, truth = build(shorts + [long_pass],
                     lambda pid, al, z: z - 30 if pid == 9 else z)
    raw = a.z.copy()
    c = correct_heights(a, CFG)
    m = a.pass_id != 9
    assert abs(np.median(c.z[m] - raw[m])) < 0.1


def test_nan_heights_are_ignored():
    a, truth = fixture()
    clean = correct_heights(a, CFG)
    idx = np.flatnonzero(a.pass_id == 2)[[3, 4, 10]]
    a.z[idx] = np.nan
    c = correct_heights(a, CFG)
    assert np.isnan(c.z[idx]).all()
    others = a.pass_id != 2
    assert np.isfinite(c.z[others]).all()
    assert all(np.isfinite(v) for v in c.offset.values())
    assert c.reliable.all() and np.isfinite(c.residual_m)
    assert abs(c.offset[2] - clean.offset[2]) < 1.5

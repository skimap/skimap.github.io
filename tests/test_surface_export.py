import dataclasses
import io
from types import SimpleNamespace

import numpy as np
from PIL import Image
from scipy import ndimage

from tests.test_surface_grid import CFG
from tests.test_surface_segments import ribbon, run
from tools.surface.area import to_xy
from tools.surface.colors import FLAT_RGB, RISE_RGB, SHADES
from tools.surface.export import (arrow_features, break_features, contour_features, flat_share, merge_tiles, segment_features,
                                  segment_stats, wash_tile)
from tools.surface.officials import Match, OfficialRun
from tools.tilemath import tile_lat, tile_lon

Z = 16


def hexrgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def geo(args):
    """Give Shaped the grid placement the Surface has."""
    a, c, s, sh = args
    return a, c, s, dataclasses.replace(sh, x0=s.x0, y0=s.y0, cell=s.cell)


def tile_over(a, x_m, y_m, z=Z):
    """The tile that holds local point (x_m, y_m) of the area, and the pixel in it."""
    from tools.surface.area import to_lonlat
    lon, lat = to_lonlat(a, x_m, y_m)
    n = 2 ** z
    fx = (lon + 180) / 360 * n
    fy = (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n
    return int(fx), int(fy), (fx % 1) * 512, (fy % 1) * 512


def centre_tile(sh, a):
    return tile_over(a, sh.x0 + sh.cell * sh.mask.shape[1] / 2, 360.0)


def test_wash_tile_colours_and_soft_edge():
    a, c, s, sh = geo(ribbon([(0, .20)]))
    sh = dataclasses.replace(sh, edge=ndimage.gaussian_filter(sh.mask.astype(float), 1.6))
    x, y, px, py = centre_tile(sh, a)
    png = wash_tile(Z, x, y, [(a, sh)])
    img = np.asarray(Image.open(io.BytesIO(png)))
    assert img.shape == (512, 512, 4)
    row = img[int(py)]
    mid = row[int(px)]
    assert tuple(mid[:3]) == hexrgb(SHADES[2]) and mid[3] == 209
    assert set(np.unique(img[..., 3])) > {0, 209}


def test_thin_cells_are_faded_and_striped():
    a, c, s, sh = geo(ribbon([(0, .20)], thin=True))
    sh = dataclasses.replace(sh, edge=ndimage.gaussian_filter(sh.mask.astype(float), 1.6))
    x, y, px, py = centre_tile(sh, a)
    img = np.asarray(Image.open(io.BytesIO(wash_tile(Z, x, y, [(a, sh)]))))
    inner = img[int(py) - 3:int(py) + 3, int(px) - 8:int(px) + 8]
    alphas = np.unique(inner[..., 3])
    assert set(alphas) <= {int(round(0.82 * 255 * 0.45))} and len(alphas) == 1
    # stripes: some pixels are lighter than the plain shade, and they follow (px + py) mod 16 < 4
    plain = np.array(hexrgb(SHADES[2]))
    light = inner[..., :3].sum(axis=2) > plain.sum() + 30
    assert light.any() and (~light).any()
    gx0 = x * 512 + int(px) - 8
    gy0 = y * 512 + int(py) - 3
    gy, gx = np.mgrid[0:6, 0:16]
    stripe = ((gx + gx0 + gy + gy0) % 16) < 4
    assert (light == stripe).all()


def test_empty_tile_is_none():
    a, c, s, sh = geo(ribbon([(0, .20)]))
    x, y, _, _ = centre_tile(sh, a)
    assert wash_tile(Z, x + 40, y, [(a, sh)]) is None


def plane_args():
    # a steep-free plane rising to the north: 0.2 gradient, 3 m cells
    a, c, s, sh = geo(ribbon([(0, .20)]))
    return a, c, s, sh


def test_contours_every_5_m_with_majors_every_25():
    a, c, s, sh = plane_args()
    feats = contour_features(a, sh, CFG)
    levels = sorted({f['properties']['e'] for f in feats})
    zin = sh.z[sh.edge > CFG['contour_inside']]
    assert levels and levels[0] >= np.nanmin(zin) - 5 and levels[-1] <= np.nanmax(zin) + 5
    assert all(e % 5 == 0 for e in levels) and np.all(np.diff(levels) == 5)
    assert all(f['properties']['m'] == int(f['properties']['e'] % 25 == 0) for f in feats)
    assert all(f['geometry']['type'] == 'LineString' for f in feats)


def test_contours_stay_inside_the_ribbon():
    a, c, s, sh = plane_args()
    sh = dataclasses.replace(sh, edge=ndimage.gaussian_filter(sh.mask.astype(float), CFG['edge_sigma']))
    feats = contour_features(a, sh, CFG)
    assert feats
    for f in feats:
        lon, lat = np.array(f['geometry']['coordinates']).T
        xy = to_xy(a, lon, lat)
        col = (xy[:, 0] - sh.x0) / sh.cell - 0.5
        row = (xy[:, 1] - sh.y0) / sh.cell - 0.5
        e = ndimage.map_coordinates(sh.edge, [row, col], order=1)
        assert (e > CFG['contour_inside'] - 0.01).all()



def test_breaks_skip_hidden_segments():
    a, c, s, sh = geo(ribbon([(0, .15), (300, .30)]))
    segs, labels = cut_segments_(a, c, s, sh)
    assert len(segs) == 2 and break_features(a, segs, labels, sh)
    assert break_features(a, segs, labels, sh, hidden=frozenset({segs[0].id})) == []
    assert break_features(a, segs, labels, sh, hidden=frozenset({'other'}))


def test_no_break_around_a_flat_area():
    a, c, s, sh = geo(ribbon([(0, .15), (300, .30)]))
    segs, labels = cut_segments_(a, c, s, sh)
    segs[1].kind = 'hub'
    assert break_features(a, segs, labels, sh) == []


def test_a_flat_area_fades_into_the_slope_and_not_into_the_ground_beside_it():
    labels = np.full((60, 20), -1)
    labels[5:30, 5:15] = 0
    labels[30:55, 5:15] = 1
    segs = [SimpleNamespace(kind='run', id='s', avg=.2), SimpleNamespace(kind='hub', id='h', avg=.02)]
    f = flat_share(segs, labels, 3.0)
    along = f[5:55, 10]
    assert (np.diff(along) >= 0).all() and np.abs(np.diff(along)).max() < 0.4  # no step at the border
    assert along[0] == 0 and along[-1] == 1 and 0.2 < f[29, 10] < 0.5 < f[30, 10] < 0.8
    assert (f[45, 5:15] == 1).all()  # its own outer edge keeps the full colour
    alone = np.full((60, 80), -1)
    alone[:, :20] = labels
    assert (flat_share(segs, alone, 3.0)[:, 25:] == 0).all()  # ground no segment holds, further off
    segs[1].avg = float('nan')
    assert flat_share(segs, labels, 3.0) is None  # not published, so not coloured
    segs[1].avg = .02
    assert flat_share(segs, labels, 3.0, frozenset({'h'})) is None and flat_share(segs[:1], labels, 3.0) is None


def test_wash_tile_is_paler_on_a_flat_area():
    a, c, s, sh = geo(ribbon([(0, .05)]))
    x, y, px, py = centre_tile(sh, a)
    img = np.asarray(Image.open(io.BytesIO(wash_tile(Z, x, y, [(a, dataclasses.replace(sh, flat=np.ones(sh.mask.shape)))]))))
    want = 0.25 * np.array(hexrgb(SHADES[0])) + 0.75 * np.array(FLAT_RGB)
    assert np.abs(img[int(py), int(px), :3] - want).max() <= 1


def test_breaks_only_between_segments():
    a, c, s, sh = geo(ribbon([(0, .15), (300, .30)]))
    segs, labels = cut_segments_(a, c, s, sh)
    assert len(segs) == 2
    lines = break_features(a, segs, labels, sh)
    assert len(lines) == 1 and lines[0]['geometry']['type'] == 'LineString'
    assert not lines[0].get('properties')
    xy = to_xy(a, *np.array(lines[0]['geometry']['coordinates']).T)
    length = np.hypot(*np.diff(xy, axis=0).T).sum()
    assert 24 <= length <= 42


def cut_segments_(a, c, s, sh):
    from tools.surface.segments import cut_segments
    return cut_segments(a, c, s, sh, CFG)


def test_segment_shapes():
    a, c, s, sh = geo(ribbon([(0, .15), (300, .30)]))
    segs, labels = cut_segments_(a, c, s, sh)
    feats = segment_features(a, segs, labels, sh)
    assert len(feats) == 2
    assert [f['properties']['id'] for f in feats] == [g.id for g in segs]
    assert all(f['properties']['r'] in (0, 1) and f['geometry']['type'] in ('Polygon', 'MultiPolygon')
               for f in feats)


def test_stats_run_is_the_group_label():
    a, c, s, sh = geo(ribbon([(0, .20)], tilt=.08))
    sg = cut_segments_(a, c, s, sh)[0][0]
    run_ = OfficialRun('r1', 'Märchenwald', 0, np.zeros((2, 2)), 3, (-2000.0, 0, 3), '18 · Märchenwald')
    assert segment_stats(a, [sg], {sg.id: Match(run_, 1, 1)})[sg.id]['run'] == '18 · Märchenwald'


def test_stats_fields():
    a, c, s, sh = geo(ribbon([(0, .20)], tilt=.08))
    segs, labels = cut_segments_(a, c, s, sh)
    sg = segs[0]
    run_ = OfficialRun('r1', 'Hang', 0, np.zeros((2, 2)))
    st = segment_stats(a, segs, {sg.id: Match(run_, 1, 2)})[sg.id]
    assert set(st) == {'avg', 'max', 'tilt', 'drop', 'len', 'width', 'passes', 'rough', 'c', 'heading',
                       'fall', 'run', 'signed', 'measured', 'verdict', 'steps', 'k', 'n', 'ends',
                       'time_s', 'd', 'line'}
    assert abs(st['avg'] - 20.0) < 1 and st['avg'] == round(st['avg'], 1)
    assert abs(st['tilt'] - 8.0) < 1 and st['drop'] == round(abs(sg.tilt) * sg.width_m)
    assert isinstance(st['len'], int) and isinstance(st['width'], int) and isinstance(st['passes'], int)
    assert isinstance(st['heading'], int) and isinstance(st['fall'], int)
    assert st['run'] == 'Hang' and st['signed'] == 0 and st['measured'] == 0
    assert st['verdict'] == 'within' and st['steps'] == 0 and st['k'] == 1 and st['n'] == 2
    assert st['ends'] == list(sg.ends) and st['rough'] is False
    assert st['d'] == sg.descents and len(st['d']) == st['passes']
    lon, lat = st['c']
    assert lon == round(lon, 6) and abs(lat - 47.0) < 0.01
    assert st['time_s'] is None or isinstance(st['time_s'], int)


def test_stats_level_and_unmatched_and_steeper():
    a, c, s, sh = geo(ribbon([(0, .30)], tilt=0.0))
    segs, _ = cut_segments_(a, c, s, sh)
    sg = segs[0]
    st = segment_stats(a, segs, {sg.id: Match(None, None, None)})[sg.id]
    assert st['tilt'] is None and st['drop'] is None and st['fall'] is None
    assert st['run'] is None and st['signed'] is None and st['verdict'] is None and st['steps'] == 0
    assert st['k'] is None and st['n'] is None and st['measured'] == 1
    run_ = OfficialRun('r1', None, 0, np.zeros((2, 2)))
    st = segment_stats(a, segs, {sg.id: Match(run_, 1, 1)})[sg.id]
    assert st['run'] is None and st['verdict'] == 'steeper' and st['steps'] == 1


def test_segment_without_any_number_is_not_exported():
    a, c, s, sh = geo(ribbon([(0, .15), (300, .30)]))
    segs, labels = cut_segments_(a, c, s, sh)
    assert len(segs) == 2
    segs[1].avg = segs[1].steepest = np.nan
    feats = segment_features(a, segs, labels, sh)
    assert [f['properties']['id'] for f in feats] == [segs[0].id]
    assert break_features(a, segs, labels, sh) == []
    assert set(segment_stats(a, segs, {})) == {segs[0].id}


def test_stats_null_numbers_give_null_measured_and_verdict():
    a, c, s, sh = geo(ribbon([(0, .20)]))
    segs, _ = cut_segments_(a, c, s, sh)
    sg = segs[0]
    sg.steepest = np.nan  # a mean without a percentile cannot happen; the guard still holds
    run_ = OfficialRun('r1', 'Hang', 0, np.zeros((2, 2)))
    st = segment_stats(a, segs, {sg.id: Match(run_, 1, 1)})
    assert st == {} or (st[sg.id]['measured'] is None and st[sg.id]['verdict'] is None)


def test_run_name_is_name_or_ref_never_the_id_and_unsigned_runs_keep_k_n():
    a, c, s, sh = geo(ribbon([(0, .30)], tilt=0.0))
    segs, _ = cut_segments_(a, c, s, sh)
    sg = segs[0]
    st = segment_stats(a, segs, {sg.id: Match(OfficialRun('a3d329735f77', None, 0, np.zeros((2, 2))), 1, 1)})[sg.id]
    assert st['run'] is None and st['k'] == 1 and st['n'] == 1 and st['verdict'] == 'steeper'
    st = segment_stats(a, segs, {sg.id: Match(OfficialRun('x', 'Jump Run', None, np.zeros((2, 2))), 2, 3)})[sg.id]
    assert st['run'] == 'Jump Run' and st['signed'] is None and st['verdict'] is None
    assert st['k'] == 2 and st['n'] == 3


def test_merge_keeps_the_more_opaque_pixel():
    def png(rgba):
        buf = io.BytesIO()
        Image.new('RGBA', (4, 4), rgba).save(buf, 'PNG')
        return buf.getvalue()
    out = np.asarray(Image.open(io.BytesIO(merge_tiles(png((1, 2, 3, 100)), png((9, 9, 9, 200))))))
    assert tuple(out[0, 0]) == (9, 9, 9, 200)
    out = np.asarray(Image.open(io.BytesIO(merge_tiles(png((1, 2, 3, 100)), png((9, 9, 9, 0))))))
    assert tuple(out[0, 0]) == (1, 2, 3, 100)


def test_blocked_contours_equal_whole_grid_contours_and_skip_holes(monkeypatch):
    from tools.surface import export
    a, c, s, sh = plane_args()
    z = sh.z.copy()
    rows, cols = np.nonzero(sh.mask)
    z[rows[len(rows) // 2] - 3:rows[len(rows) // 2] + 3, cols[len(cols) // 2] - 3:cols[len(cols) // 2] + 3] = np.nan
    sh = dataclasses.replace(sh, z=z, edge=ndimage.gaussian_filter(sh.mask.astype(float), CFG['edge_sigma']))

    def summary():
        fs = contour_features(a, sh, CFG)
        return sorted((f['properties']['e'], round(len(f['geometry']['coordinates']), -1)) for f in fs), fs

    whole, fs_whole = summary()
    monkeypatch.setattr(export, 'CONTOUR_BLOCK', 17)
    blocked, fs_blocked = summary()
    assert [e for e, _ in blocked] == [e for e, _ in whole]
    assert abs(sum(n for _, n in blocked) - sum(n for _, n in whole)) <= 0.05 * sum(n for _, n in whole)
    # no vertex inside the NaN hole
    hole = np.zeros(sh.mask.shape, bool)
    hole[np.isnan(z) & sh.mask] = True
    for f in fs_blocked:
        xy = to_xy(a, *np.array(f['geometry']['coordinates']).T)
        col = np.rint((xy[:, 0] - sh.x0) / sh.cell - 0.5).astype(int)
        row = np.rint((xy[:, 1] - sh.y0) / sh.cell - 0.5).astype(int)
        assert not hole[row, col].any()


def rise_args():
    return geo(ribbon([(0, .15), (300, -.06), (420, .15)]))


def test_uphill_segment_has_its_climb_and_flag():
    a, c, s, sh = rise_args()
    segs, labels = cut_segments_(a, c, s, sh)
    rise = next(g for g in segs if g.up is not None)
    st = segment_stats(a, segs, {})
    assert isinstance(st[rise.id]['up'], int) and st[rise.id]['up'] == round(rise.up) and 4 <= rise.up <= 7.3
    assert all('up' not in st[g.id] for g in segs if g is not rise)
    feats = {f['properties']['id']: f['properties'] for f in segment_features(a, segs, labels, sh)}
    assert feats[rise.id]['u'] == 1
    assert all('u' not in p for k, p in feats.items() if k != rise.id)


def test_arrows_every_40_m_up_the_rise():
    a, c, s, sh = rise_args()
    segs, labels = cut_segments_(a, c, s, sh)
    rise = next(g for g in segs if g.up is not None)
    arrows = [f for f in arrow_features(a, segs, labels, sh) if f['properties']['k'] == 'u']
    assert len(arrows) == 3  # 120 m
    assert all(f['geometry']['type'] == 'Point' for f in arrows)
    assert all(f['properties'] == {'id': rise.id, 'b': 180, 'k': 'u'} for f in arrows)  # skied southwards
    xy = to_xy(a, *np.array([f['geometry']['coordinates'] for f in arrows]).T)
    assert np.allclose(np.abs(np.diff(xy[:, 1])), 40, atol=4)


def test_a_segment_without_a_rise_has_one_arrow_at_its_middle():
    a, c, s, sh = geo(ribbon([(0, .20)]))
    segs, labels = cut_segments_(a, c, s, sh)
    f, = arrow_features(a, segs, labels, sh)
    assert f['properties'] == {'id': segs[0].id, 'b': 180, 'k': 'a', 'len': round(segs[0].length_m), 'w': 1}
    x, y = to_xy(a, *f['geometry']['coordinates'])
    assert abs(x - segs[0].line[:, 0].mean()) < 5 and abs(y - segs[0].line[:, 1].mean()) < 10
    assert arrow_features(a, [], None, sh) == []


def test_an_arrow_is_white_on_a_dark_shade_only():
    def w(steep, **kw):
        a, c, s, sh = geo(ribbon([(0, steep)], **kw))
        segs, labels = cut_segments_(a, c, s, sh)
        return arrow_features(a, segs, labels, sh)[0]['properties']['w']
    assert w(.05) == 0 and w(.15) == 0 and w(.20) == 1 and w(.27) == 0 and w(.33) == 1 and w(.45) == 1
    assert w(.45, thin=True) == 0  # a thin wash is faded


def test_only_a_tilted_segment_has_its_centre_line():
    a, c, s, sh = geo(ribbon([(0, .20)], tilt=.08))
    segs, _ = cut_segments_(a, c, s, sh)
    line = segment_stats(a, segs, {})[segs[0].id]['line']
    assert 2 <= len(line) <= 12
    assert all(v == round(v, 5) for p in line for v in p)
    xy = to_xy(a, *np.array(line).T)
    assert line[0][1] > line[-1][1]  # in the direction of travel: skied southwards
    assert np.abs(xy[:, 0]).max() < 5 and np.ptp(xy[:, 1]) > segs[0].length_m - 40
    a, c, s, sh = geo(ribbon([(0, .20)]))
    segs, _ = cut_segments_(a, c, s, sh)
    assert 'line' not in segment_stats(a, segs, {})[segs[0].id]


def test_a_winding_centre_line_keeps_at_most_12_points():
    a, c, s, sh = geo(ribbon([(0, .20)], tilt=.08))
    segs, _ = cut_segments_(a, c, s, sh)
    y = np.linspace(600, 0, 200)
    segs[0].line = np.stack([40 * np.sin(y / 20), y], axis=1)
    line = segment_stats(a, segs, {})[segs[0].id]['line']
    assert 8 <= len(line) <= 12


def test_wash_tile_colours_a_rise_grey_blue():
    a, c, s, sh = geo(ribbon([(0, -.06)]))
    x, y, px, py = centre_tile(sh, a)
    img = np.asarray(Image.open(io.BytesIO(wash_tile(Z, x, y, [(a, sh)]))))
    assert tuple(img[int(py), int(px), :3]) == RISE_RGB

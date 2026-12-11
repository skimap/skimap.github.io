import json
import math
import random
from pathlib import Path

import pytest
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

from tools import offline_index as oi
from tools.offline_index import build_offline_index, bucket_source, local_source, write_offline_index
from tools.upload_r2 import LocalClient

KM_LAT = 1 / 111.195


def km_lon(km, lat):
    return km / (111.195 * math.cos(math.radians(lat)))


def points(tmp_path, descents):
    """descents: {id: [(lon, lat), ...]} -> a points.csv."""
    p = tmp_path / 'points.csv'
    rows = ['d,lon,lat,ele,t']
    for d, pts in descents.items():
        rows += [f'{d},{lon},{lat},1000,0' for lon, lat in pts]
    p.write_text('\n'.join(rows) + '\n')
    return p


def tile_at(lon, lat, z):
    return zxy_to_tileid(z, oi._tile_x(lon, z), oi._tile_y(lat, z))


def archive(path, tiles, min_zoom=None, max_zoom=None):
    """tiles: {tile_id: bytes} -> a PMTiles archive; returns its path."""
    from pmtiles.tile import tileid_to_zxy
    zooms = [tileid_to_zxy(t)[0] for t in tiles]
    with open(path, 'wb') as f:
        w = Writer(f)
        for tid in sorted(tiles):
            w.write_tile(tid, tiles[tid])
        w.finalize({'tile_type': TileType.MVT, 'tile_compression': Compression.NONE,
                    'min_zoom': min_zoom if min_zoom is not None else min(zooms),
                    'max_zoom': max_zoom if max_zoom is not None else max(zooms),
                    'min_lon_e7': 0, 'min_lat_e7': 0, 'max_lon_e7': 0, 'max_lat_e7': 0,
                    'center_zoom': 0, 'center_lon_e7': 0, 'center_lat_e7': 0}, {})
    return path


A = [47.2, 12.7]
B = [47.2, 12.7 + km_lon(20, 47.2)]  # 20 km east of A
RESORTS = {'A': A, 'B': B}


def test_descent_assigned_to_nearest_resort_within_15_km(tmp_path):
    lat, lon = A
    d = [(lon + km_lon(2, lat) + i * 1e-4, lat + i * 1e-4) for i in range(5)]
    boxes = oi.area_boxes(points(tmp_path, {'x': d}), RESORTS)
    w, s, e, n = boxes['A']
    pad_lon, pad_lat = km_lon(1, lat), KM_LAT
    assert w == pytest.approx(min(p[0] for p in d) - pad_lon, abs=1e-9)
    assert e == pytest.approx(max(p[0] for p in d) + pad_lon, abs=1e-9)
    assert s == pytest.approx(min(p[1] for p in d) - pad_lat, abs=1e-9)
    assert n == pytest.approx(max(p[1] for p in d) + pad_lat, abs=1e-9)
    bw, _, be, _ = boxes['B']
    assert (be - bw) == pytest.approx(km_lon(5, B[0]), rel=0.01)
    assert (bw + be) / 2 == pytest.approx(B[1])


def test_descent_beyond_15_km_is_ignored(tmp_path):
    lat, lon = A
    far = [(lon - km_lon(16, lat), lat), (lon - km_lon(16, lat) + 1e-4, lat)]  # 16 km west of A, 36 km from B
    with_far = oi.area_boxes(points(tmp_path, {'x': far}), RESORTS)
    assert with_far == oi.area_boxes(points(tmp_path, {}), RESORTS)


def test_bbox_capped_at_30_km(tmp_path):
    lat, lon = A
    d = [(lon - km_lon(25, lat), lat - 25 * KM_LAT), (lon + km_lon(25, lat), lat + 25 * KM_LAT)]
    # one descent whose centroid is at the resort but whose points reach 25 km each way
    d.append((lon, lat))
    d.append((lon, lat))
    w, s, e, n = oi.area_boxes(points(tmp_path, {'x': d}), {'A': A})['A']
    assert lon - w == pytest.approx(km_lon(15, lat), rel=1e-6) and e - lon == pytest.approx(km_lon(15, lat), rel=1e-6)
    assert lat - s == pytest.approx(15 * KM_LAT, rel=1e-6) and n - lat == pytest.approx(15 * KM_LAT, rel=1e-6)


def test_lists_only_tiles_inside_bbox_up_to_archive_maxzoom(tmp_path):
    lat, lon = A
    pts = points(tmp_path, {'x': [(lon, lat), (lon + 1e-3, lat + 1e-3)]})  # box about 2 km around A
    inside = {tile_at(lon, lat, z): b'i' * (z + 1) for z in (12, 13, 14)}
    inside[tile_at(lon, lat, 14) + 1] = b'n' * 9  # the neighbour in id order: may or may not be inside
    far = {tile_at(lon + 0.5, lat, z): b'o' * 7 for z in (12, 13, 14)}
    path = archive(tmp_path / 'tracks.pmtiles', {**inside, **far})
    box = oi.area_boxes(pts, {'A': A})['A']
    wanted = {t for z in (12, 13, 14) for t in oi._tile_ids(box, z) if t in inside}
    res = build_offline_index(pts, {'A': A}, {'tracks': local_source(path)}, {})
    got = res['areas']['A']['archives']['tracks']
    ids = {got['tiles'][i] + k for i in range(0, len(got['tiles']), 2) for k in range(got['tiles'][i + 1])}
    assert ids == wanted and not ids & set(far)
    assert got['bytes'] == sum(len(inside[t]) for t in wanted)
    assert got['tiles'][::2] == sorted(got['tiles'][::2])


def test_runs_are_collapsed(tmp_path):
    assert oi._runs([5, 3, 4, 9, 10, 20]) == [3, 3, 9, 2, 20, 1]
    assert oi._runs([]) == []


def test_basemap_region_tier_uses_20_km_pad(tmp_path):
    lat, lon = A
    pts = points(tmp_path, {})  # no descents: 5 km box around A
    # a point west of A, 10+ km out, in another z10 tile: outside the 5 km box, inside the 20 km pad
    shifted = lon - km_lon(10, lat)
    assert oi._tile_x(shifted, 10) != oi._tile_x(lon, 10)
    z10, z11 = tile_at(shifted, lat, 10), tile_at(shifted, lat, 11)
    tiles = {z10: b'x' * 5, z11: b'y' * 6}
    base = archive(tmp_path / 'basemap.pmtiles', tiles)
    shade = archive(tmp_path / 'hillshade.pmtiles', tiles)
    res = build_offline_index(pts, {'A': A}, {'basemap': local_source(base), 'hillshade': local_source(shade)}, {})
    arch = res['areas']['A']['archives']
    assert arch['basemap']['tiles'] == [z10, 1] and arch['basemap']['bytes'] == 5
    assert arch['hillshade']['tiles'] == [] and arch['hillshade']['bytes'] == 0


def test_area_bytes_include_json_sizes(tmp_path):
    lat, lon = A
    path = archive(tmp_path / 'tracks.pmtiles', {tile_at(lon, lat, 12): b'z' * 11})
    res = build_offline_index(points(tmp_path, {}), {'A': A}, {'tracks': local_source(path)},
                              {'descents': 100, 'segstats': 2000})
    assert res['json'] == {'descents': 100, 'segstats': 2000}
    assert res['areas']['A']['bytes'] == 11 + 100 + 2000
    assert res['areas']['A']['point'] == A and len(res['areas']['A']['bbox']) == 4


def test_area_bytes_include_sun(tmp_path):
    lat, lon = A
    path = archive(tmp_path / 'tracks.pmtiles', {tile_at(lon, lat, 12): b'z' * 11})
    pts = points(tmp_path, {})
    other = [lat + 1, lon]
    args = (pts, {'A': A, 'B': other}, {'tracks': local_source(path)}, {'descents': 100})
    plain = build_offline_index(*args)
    res = build_offline_index(*args, sun_sizes={'A': 1234})
    assert res['areas']['A']['sun'] == 1234
    assert res['areas']['A']['bytes'] == plain['areas']['A']['bytes'] + 1234
    assert 'sun' not in res['areas']['B'] and res['areas']['B']['bytes'] == plain['areas']['B']['bytes']


def test_cli_reads_sun_sizes_from_the_manifest(tmp_path, monkeypatch):
    lat, lon = A
    site = tmp_path / 'site'
    (site / 'v' / '1').mkdir(parents=True)
    archive(site / 'v' / '1' / 'tracks.pmtiles', {tile_at(lon, lat, 12): b'z'})
    (site / 'v' / '1' / 'sun.bin').write_bytes(b'sun')
    (site / 'latest.json').write_text(json.dumps({'version': '1', 'tracks': 'v/1/tracks.pmtiles',
                                                  'sun': 'v/1/sun.bin'}))
    monkeypatch.setattr(oi, 'load_resorts', lambda: {'A': A})
    monkeypatch.setattr(oi, 'sun_area_bytes', lambda p: {'A': 77})
    oi.main([str(site), str(points(tmp_path, {}))])
    assert json.loads((site / 'v' / '1' / 'offline.json').read_text())['areas']['A']['sun'] == 77


def test_offline_index_counts_routes_json(tmp_path, monkeypatch):
    lat, lon = A
    site = tmp_path / 'site'
    (site / 'v' / 'b1').mkdir(parents=True)
    tracks = archive(site / 'v' / 'b1' / 'tracks.pmtiles', {tile_at(lon, lat, 12): b'z'})
    for name, size in (('descents', 7), ('segments', 9), ('routes', 13)):
        (site / 'v' / 'b1' / f'{name}.json').write_bytes(b'x' * size)
    (site / 'latest.json').write_text(json.dumps({
        'version': 'b1', 'tracks': 'v/b1/tracks.pmtiles', 'descents': 'v/b1/descents.json',
        'segstats': 'v/b1/segments.json', 'routes': 'v/b1/routes.json'}))
    monkeypatch.setattr(oi, 'load_resorts', lambda: {'A': A})
    oi.main([str(site), str(points(tmp_path, {}))])
    index = json.loads((site / 'v' / 'b1' / 'offline.json').read_text())
    assert index['json'] == {'descents': 7, 'segstats': 9, 'routes': 13}
    assert tracks.exists()


def test_missing_archive_source_is_skipped(tmp_path):
    lat, lon = A
    path = archive(tmp_path / 'tracks.pmtiles', {tile_at(lon, lat, 12): b'z'})
    res = build_offline_index(points(tmp_path, {}), {'A': A}, {'tracks': local_source(path)}, {})
    assert set(res['areas']['A']['archives']) == {'tracks'}


def test_leaf_directories_are_followed(tmp_path):
    lat, lon = A
    rng = random.Random(1)  # scattered ids do not compress, so the root directory overflows into leaves
    ids = {tid: b'p' * rng.randrange(1, 9) for tid in rng.sample(range(zxy_to_tileid(14, 0, 0), zxy_to_tileid(15, 0, 0)), 20000)}
    here = {tile_at(lon, lat, 14): b'q' * 4}
    path = archive(tmp_path / 'tracks.pmtiles', {**ids, **here})
    assert oi._Archive(local_source(path)).header['leaf_directory_length'] > 0
    res = build_offline_index(points(tmp_path, {}), {'A': A}, {'tracks': local_source(path)}, {})
    assert res['areas']['A']['archives']['tracks']['bytes'] == 4


def test_bucket_source_reads_ranges(tmp_path):
    (tmp_path / 'base').mkdir()
    (tmp_path / 'base' / 'f.bin').write_bytes(bytes(range(100)))
    read = bucket_source(LocalClient(tmp_path), 'b', 'base/f.bin')
    assert read(10, 10) == bytes(range(10, 20))


def test_write_and_cli(tmp_path, monkeypatch):
    # The real resort list is generated by merge.py and gitignored.
    monkeypatch.setattr(oi, 'load_resorts', lambda: {'A': A, 'Jasna Low Tatras': [48.95, 19.58]})
    lat, lon = A
    site = tmp_path / 'site'
    (site / 'v' / '1').mkdir(parents=True)
    archive(site / 'v' / '1' / 'tracks.pmtiles', {tile_at(lon, lat, 12): b'z' * 3})
    (site / 'v' / '1' / 'descents.json').write_text('[]')
    (site / 'latest.json').write_text(json.dumps({'version': '1', 'tracks': 'v/1/tracks.pmtiles',
                                                  'descents': 'v/1/descents.json'}))
    pts = points(tmp_path, {})
    out = write_offline_index(pts, {'A': A}, {'tracks': local_source(site / 'v/1/tracks.pmtiles')}, {'descents': 2},
                              tmp_path / 'o.json')
    assert json.loads(out.read_text())['format'] == 1
    oi.main([str(site), str(pts)])
    m = json.loads((site / 'latest.json').read_text())
    assert m['offline'] == 'v/1/offline.json'
    areas = json.loads((site / m['offline']).read_text())['areas']
    assert len(areas) == 2 and areas['Jasna Low Tatras']['archives']['tracks']['tiles'] == []

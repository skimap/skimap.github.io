import json
import math
import random

import numpy as np
import pytest
from pmtiles.reader import Reader
from pmtiles.tile import Compression, TileType, deserialize_directory, tileid_to_zxy, zxy_to_tileid
from pmtiles.writer import Writer

from tools import offline_index as oi
from tools.offline_index import build_offline_index, bucket_source, local_source
from tools.sun_format import write_sun_blocks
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


def east(point, km):
    return [point[0], point[1] + km_lon(km, point[0])]


def entry(aid, name, point):
    return {'id': aid, 'name': name, 'lat': point[0], 'lon': point[1]}


def runs_file(tmp_path, runs):
    """runs: [(area id, [(lon, lat), ...])] -> an eu_all_runs.geojsonl."""
    p = tmp_path / 'eu_all_runs.geojsonl'
    p.write_text(''.join(json.dumps({'type': 'Feature', 'properties': {'area': a},
                                     'geometry': {'type': 'LineString', 'coordinates': c}}) + '\n' for a, c in runs))
    return p


def rows(index):
    """id -> the row's fields by name, with the archives' bytes under their names."""
    keys = ('id', 'name', 'was', 'lat', 'lon', 'w', 's', 'e', 'n', 'sunFile', 'sunName', 'sunBytes', 'shade')
    out = {}
    for row in index['areas']:
        assert len(row) == len(keys) + 1
        r = dict(zip(keys, row))
        r['bytes'] = dict(zip(index['archives'], row[-1], strict=True))
        r['box'] = row[5:9]
        out[r['id']] = r
    return out


def build(tmp_path, resorts, areas=(), runs=(), descents=None, **kw):
    kw.setdefault('sources', {})
    kw.setdefault('json_sizes', {})
    return build_offline_index(points(tmp_path, descents or {}), resorts, areas=list(areas),
                               runs=runs_file(tmp_path, runs), **kw)


def assert_box(box, w, s, e, n):
    """box is [w, s, e, n] rounded outwards to 4 decimals."""
    assert [round(v, 4) for v in box] == box
    assert w - 1e-4 - 1e-9 <= box[0] <= w + 1e-9 and s - 1e-4 - 1e-9 <= box[1] <= s + 1e-9
    assert e - 1e-9 <= box[2] <= e + 1e-4 + 1e-9 and n - 1e-9 <= box[3] <= n + 1e-4 + 1e-9


def padded(point, lons, lats):
    lat = point[0]
    return (min(lons) - km_lon(1, lat), min(lats) - KM_LAT, max(lons) + km_lon(1, lat), max(lats) + KM_LAT)


def around(point, km):
    lat, lon = point
    return (lon - km_lon(km / 2, lat), lat - km / 2 * KM_LAT, lon + km_lon(km / 2, lat), lat + km / 2 * KM_LAT)


@pytest.mark.parametrize('name, km, merged', [('A', 5, True), ('Other', 1, True), ('Other', 3, False),
                                              ('A', 16, False)])
def test_a_resort_merges_with_the_same_name_nearby_or_any_entry_close(tmp_path, name, km, merged):
    got = rows(build(tmp_path, {'A': A}, [entry('0f', name, east(A, km))]))
    if merged:
        assert set(got) == {'0f'}
        assert (got['0f']['name'], got['0f']['was']) == ('A', 'A')
        assert (got['0f']['lat'], got['0f']['lon']) == (round(A[0], 4), round(A[1], 4))
    else:
        assert set(got) == {'0f', 'A'}
        assert (got['0f']['name'], got['0f']['was']) == (name, None)
        assert (got['A']['name'], got['A']['was']) == ('A', 'A')


def test_the_same_name_wins_over_a_nearer_entry(tmp_path):
    got = rows(build(tmp_path, {'A': A}, [entry('1', 'Other', east(A, 0.5)), entry('2', 'A', east(A, 8))]))
    assert got['2']['was'] == 'A' and got['1']['was'] is None and set(got) == {'1', '2'}


def test_two_resorts_never_take_the_same_entry(tmp_path):
    resorts = {'Far': east(A, -1.5), 'Near': east(A, 0.5)}
    got = rows(build(tmp_path, resorts, [entry('1', None, A)]))
    assert got['1']['was'] == 'Near' and got['Far']['was'] == 'Far' and set(got) == {'1', 'Far'}


def test_areas_are_sorted_by_id_and_an_unnamed_one_has_no_name(tmp_path):
    index = build(tmp_path, {'Z': A, 'B': east(A, 50)}, [entry('f0', '', east(A, 100)), entry('0a', None, east(A, 200))])
    assert [r[0] for r in index['areas']] == ['0a', 'B', 'Z', 'f0']
    assert rows(index)['f0']['name'] is None and rows(index)['0a']['name'] is None


def test_box_from_the_areas_runs(tmp_path):
    lat, lon = A
    lons, lats = [lon - 0.01, lon + 0.02], [lat - 0.01, lat + 0.005]
    got = rows(build(tmp_path, {}, [entry('1', 'X', A), entry('2', 'Y', A)],
                     [('1', [(lons[0], lats[1]), (lon, lat)]), ('1', [(lons[1], lats[0]), (lon, lat)]),
                      ('2', [(lon, lat), (lon + 0.1, lat)]), (None, [(lon - 1, lat), (lon, lat)])]))
    assert_box(got['1']['box'], *padded(A, lons, lats))


def test_box_joins_runs_and_the_resorts_descents(tmp_path):
    lat, lon = A
    got = rows(build(tmp_path, {'A': A}, [entry('1', 'A', A)],
                     [('1', [(lon, lat), (lon + 0.02, lat + 0.01)])],
                     {'x': [(lon - 0.03, lat - 0.02), (lon, lat)]}))
    assert_box(got['1']['box'], *padded(A, [lon - 0.03, lon + 0.02], [lat - 0.02, lat + 0.01]))


def test_a_box_without_runs_or_descents_is_5_km_around_the_point(tmp_path):
    got = rows(build(tmp_path, {'A': A}, [entry('1', 'X', east(A, 50))]))
    assert_box(got['A']['box'], *around(A, 5))
    assert_box(got['1']['box'], *around((round(east(A, 50)[0], 4), round(east(A, 50)[1], 4)), 5))


def test_the_box_is_capped_at_30_km(tmp_path):
    lat, lon = A
    got = rows(build(tmp_path, {}, [entry('1', 'X', A)],
                     [('1', [(lon - km_lon(25, lat), lat - 25 * KM_LAT), (lon + km_lon(25, lat), lat + 25 * KM_LAT)])]))
    assert_box(got['1']['box'], *around(A, 30))


def test_runs_all_beyond_the_cap_leave_the_box_around_the_point(tmp_path):
    lat, lon = A
    got = rows(build(tmp_path, {}, [entry('1', 'X', A)],
                     [('1', [(lon + km_lon(40, lat), lat), (lon + km_lon(42, lat), lat)])]))
    assert_box(got['1']['box'], *around(A, 5))


def test_descent_beyond_15_km_is_ignored(tmp_path):
    lat, lon = A
    far = [(lon - km_lon(16, lat), lat), (lon - km_lon(16, lat) + 1e-4, lat)]  # 16 km west of A, 36 km from B
    assert build(tmp_path, RESORTS, descents={'x': far}) == build(tmp_path, RESORTS)


def test_without_areas_or_runs_the_resorts_alone_are_listed(tmp_path):
    areas = [entry('1', 'X', east(A, 100))]
    args = (points(tmp_path, {}), RESORTS, {}, {})
    for kw in ({}, {'areas': areas}, {'runs': runs_file(tmp_path, [])},
               {'areas': areas, 'runs': tmp_path / 'no-runs.geojsonl'}):
        got = rows(build_offline_index(*args, **kw))
        assert set(got) == {'A', 'B'}
        assert got['A']['was'] == got['A']['name'] == 'A'


def test_europe_bytes_are_the_tiles_of_the_box(tmp_path):
    lat, lon = A  # 5 km box around A
    inside = {tile_at(lon, lat, 9): b'a' * 5, tile_at(lon, lat, 14): b'b' * 7}
    outside = {tile_at(lon + 0.5, lat, 14): b'c' * 11,
               tile_at(lon - km_lon(10, lat), lat, 14): b'd' * 13}  # only the basemap reaches out to 10 km
    path = archive(tmp_path / 'europe.pmtiles', {**inside, **outside})
    index = build(tmp_path, {'A': A}, sources={'europe': local_source(path)})
    assert index['format'] == 2
    assert index['archives'] == ['basemap', 'hillshade', 'tracks', 'heat', 'surface', 'segments', 'europe']
    assert rows(index)['A']['bytes'] == {**dict.fromkeys(index['archives'], 0), 'europe': 12}


def test_basemap_low_zooms_reach_20_km_beyond_the_box(tmp_path):
    lat, lon = A
    shifted = lon - km_lon(10, lat)  # outside the 5 km box, inside the 20 km pad
    assert oi._tile_x(shifted, 10) != oi._tile_x(lon, 10)
    tiles = {tile_at(shifted, lat, 10): b'x' * 5, tile_at(shifted, lat, 11): b'y' * 6,
             tile_at(lon, lat, 11): b'z' * 2}
    base = archive(tmp_path / 'basemap.pmtiles', tiles)
    shade = archive(tmp_path / 'hillshade.pmtiles', tiles)
    got = rows(build(tmp_path, {'A': A}, sources={'basemap': local_source(base), 'hillshade': local_source(shade)}))
    assert got['A']['bytes']['basemap'] == 5 + 2
    assert got['A']['bytes']['hillshade'] == 2


def test_identical_tiles_stored_once_count_for_each_tile(tmp_path):
    lat, lon = A
    box = around(A, 5)
    here = oi._box_ids([box], 14)[0].tolist()
    path = archive(tmp_path / 'tracks.pmtiles', {t: b'same' for t in here})
    header = oi._Archive(local_source(path)).header
    entries = deserialize_directory(local_source(path)(header['root_offset'], header['root_length']))
    assert len(entries) < len(here)  # the writer made runs of them
    got = rows(build(tmp_path, {'A': A}, sources={'tracks': local_source(path)}))
    assert got['A']['bytes']['tracks'] == 4 * len(here)


def test_leaf_directories_give_the_readers_lengths(tmp_path):
    lat, lon = A
    rng = random.Random(1)  # scattered ids do not compress, so the root directory overflows into leaves
    ids = {tid: b'p' * rng.randrange(1, 9)
           for tid in rng.sample(range(zxy_to_tileid(14, 0, 0), zxy_to_tileid(15, 0, 0)), 25000)}
    here = tile_at(lon, lat, 14)
    path = archive(tmp_path / 'tracks.pmtiles', {**ids, here: b'q' * 40})
    read, asked = local_source(path), []

    def counting(offset, length):
        asked.append((offset, length))
        return read(offset, length)

    arch = oi._Archive(counting)
    assert arch.header['leaf_directory_length'] > 0
    sample = rng.sample(sorted(ids), 100) + [t + 1 for t in rng.sample(sorted(ids), 100)] + [here, 0, 2 ** 40]
    reader = Reader(lambda o, n: read(o, n))
    want = [len(reader.get(*tileid_to_zxy(t)) or b'') if t < 2 ** 40 else 0 for t in sample]
    assert arch.lengths(np.array(sample)).tolist() == want
    arch.lengths(np.array(sample))
    assert len(asked) == len(set(asked))
    got = rows(build(tmp_path, {'A': A}, sources={'tracks': local_source(path)}))
    assert got['A']['bytes']['tracks'] >= 40


def test_tile_ids_match_the_pmtiles_library():
    box = [12.62, 47.15, 12.76, 47.23]
    for z in (0, 1, 5, 9, 14, 16):
        want = [zxy_to_tileid(z, x, y) for x in range(oi._tile_x(box[0], z), oi._tile_x(box[2], z) + 1)
                for y in range(oi._tile_y(box[3], z), oi._tile_y(box[1], z) + 1)]
        assert oi._box_ids([box], z)[0].tolist() == want


def test_sun_comes_from_sun_bin_then_sun_eu_bin(tmp_path):
    areas = [entry('1', 'A', A), entry('2', 'X', east(A, 50)), entry('3', 'X', east(A, 100)),
             entry('4', 'Dark', east(A, 150))]
    got = rows(build(tmp_path, {'A': A}, areas, sun_sizes={'A': 111},
                     eu_sun_sizes={'A': 999, 'X': 222, 'X 2': 333}))

    def sun(aid):
        return got[aid]['sunFile'], got[aid]['sunName'], got[aid]['sunBytes']

    assert sun('1') == (1, 'A', 111)
    assert sun('2') == (2, 'X', 222) and sun('3') == (2, 'X 2', 333)
    assert sun('4') == (0, None, 0)


def test_sun_blocks_leaves_out_areas_without_data(tmp_path):
    path = write_sun_blocks(tmp_path / 'sun.bin', [({'name': 'A'}, b'12345'), ({'name': 'B'}, b'')])
    assert oi.sun_blocks(path) == {'A': path.stat().st_size}


def test_shade_bytes_are_the_listed_tiles_of_the_box(tmp_path):
    lat, lon = A
    client = LocalClient(tmp_path / 'bucket')

    def put(z, lon_, size):
        client.put_object('b', f'europe/hillshade/v1/{z}/{oi._tile_x(lon_, z)}/{oi._tile_y(lat, z)}.png', b'h' * size)

    for z, size in ((8, 3), (9, 5), (10, 7)):
        put(z, lon, size)
    put(7, lon, 100)
    put(10, lon + 2, 1000)
    shade = oi.shade_sizes(client, 'b')
    assert rows(build(tmp_path, {'A': A}, shade=shade))['A']['shade'] == 15
    assert rows(build(tmp_path, {'A': A}))['A']['shade'] == 0


def test_json_holds_the_sizes_given(tmp_path):
    index = build(tmp_path, {'A': A}, json_sizes={'descents': 100, 'areas': 2000})
    assert index['json'] == {'descents': 100, 'areas': 2000}


def test_bucket_source_reads_ranges(tmp_path):
    (tmp_path / 'base').mkdir()
    (tmp_path / 'base' / 'f.bin').write_bytes(bytes(range(100)))
    read = bucket_source(LocalClient(tmp_path), 'b', 'base/f.bin')
    assert read(10, 10) == bytes(range(10, 20))


def test_cli_indexes_a_local_site(tmp_path, monkeypatch):
    # The real resort list is generated by merge.py and gitignored.
    monkeypatch.setattr(oi, 'load_resorts', lambda: {'A': A})
    lat, lon = A
    site = tmp_path / 'site'
    v = site / 'v' / 'b1'
    v.mkdir(parents=True)
    archive(v / 'tracks.pmtiles', {tile_at(lon, lat, 12): b'z' * 3})
    for name, size in (('descents', 7), ('segments', 9), ('routes', 13), ('routes-eu', 15)):
        (v / f'{name}.json').write_bytes(b'x' * size)
    (v / 'areas.json').write_text(json.dumps({'areas': [entry('1', 'X', east(A, 50))]}))
    write_sun_blocks(v / 'sun.bin', [({'name': 'A'}, b'12345')])
    write_sun_blocks(v / 'sun-eu.bin', [({'name': 'X'}, b'123')])
    tile = site / f'europe/hillshade/v1/10/{oi._tile_x(lon, 10)}/{oi._tile_y(lat, 10)}.png'
    tile.parent.mkdir(parents=True)
    tile.write_bytes(b'h' * 21)
    (site / 'latest.json').write_text(json.dumps({
        'version': 'b1', 'tracks': 'v/b1/tracks.pmtiles', 'descents': 'v/b1/descents.json',
        'segstats': 'v/b1/segments.json', 'routes': 'v/b1/routes.json', 'routeseu': 'v/b1/routes-eu.json',
        'areas': 'v/b1/areas.json', 'sun': 'v/b1/sun.bin', 'suneu': 'v/b1/sun-eu.bin',
        'euhillshade': 'europe/hillshade/v1/{z}/{x}/{y}.png'}))
    pts = points(tmp_path, {})

    oi.main([str(site), str(pts)])  # no runs file: the resorts alone
    m = json.loads((site / 'latest.json').read_text())
    assert m['offline'] == 'v/b1/offline.json'
    assert set(rows(json.loads((site / m['offline']).read_text()))) == {'A'}

    oi.main([str(site), str(pts), str(runs_file(tmp_path, []))])
    index = json.loads((site / m['offline']).read_text())
    assert index['json'] == {'descents': 7, 'segstats': 9, 'routes': 13, 'routeseu': 15,
                             'areas': (v / 'areas.json').stat().st_size}
    got = rows(index)
    assert got['A']['shade'] == 21 and got['A']['sunFile'] == 1 and got['1']['sunFile'] == 2
    assert got['A']['bytes']['tracks'] == 3

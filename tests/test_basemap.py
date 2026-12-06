import json
from pathlib import Path

from pmtiles.reader import MmapSource, Reader
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

from tools.build_basemap import basemap_key, extract_cmds, merge_archives, region_geojson

CFG = {"protomaps_build": "20261201", "resort_pad_km": 12, "region_pad_km": 150,
       "region_max_zoom": 10, "resort_max_zoom": 15}
BBOXES = {"Kaprun": (12.5, 47.1, 12.9, 47.3), "Zell": (12.7, 47.25, 12.9, 47.4)}


def test_basemap_key_stable():
    k = basemap_key(BBOXES, CFG)
    assert len(k) == 12 and int(k, 16) >= 0
    assert basemap_key(dict(reversed(BBOXES.items())), dict(CFG)) == k
    assert basemap_key(BBOXES, {**CFG, "protomaps_build": "20261202"}) != k
    assert basemap_key(BBOXES, {**CFG, "resort_max_zoom": 14}) != k


def test_extract_cmds(tmp_path):
    cmds = extract_cmds(BBOXES, CFG, tmp_path)
    assert len(cmds) == len(BBOXES) + 1
    src = 'https://build.protomaps.com/20261201.pmtiles'
    region = cmds[0]
    assert region[:4] == ['pmtiles', 'extract', src, str(tmp_path / 'region.pmtiles')]
    assert f'--region={tmp_path / "region.geojson"}' in region and '--maxzoom=10' in region
    for cmd in cmds[1:]:
        assert cmd[2] == src and '--minzoom=11' in cmd and '--maxzoom=15' in cmd
        bbox = next(a for a in cmd if a.startswith('--bbox='))[7:].split(',')
        assert len(bbox) == 4 and all(len(v.split('.')[1]) == 6 for v in bbox)


def test_region_geojson_pads_each_resort():
    gj = region_geojson(BBOXES, CFG)
    assert gj['type'] == 'MultiPolygon' and len(gj['coordinates']) == 2
    ring = gj['coordinates'][0][0]
    lons = [p[0] for p in ring]
    assert ring[0] == ring[-1] and min(lons) < 12.5 - 1.5 and max(lons) > 12.9 + 1.5


def _archive(path: Path, tiles: dict[int, bytes], name: str):
    with open(path, 'wb') as f:
        w = Writer(f)
        for tid in sorted(tiles):
            w.write_tile(tid, tiles[tid])
        w.finalize({'tile_type': TileType.MVT, 'tile_compression': Compression.GZIP,
                    'min_zoom': 0, 'max_zoom': 2, 'min_lon_e7': -10 * 10**7, 'min_lat_e7': -10 * 10**7,
                    'max_lon_e7': 10 * 10**7, 'max_lat_e7': 10 * 10**7, 'center_zoom': 1,
                    'center_lon_e7': 0, 'center_lat_e7': 0}, {'name': name})


def test_merge_archives_dedup(tmp_path):
    a, b, out = tmp_path / 'a.pmtiles', tmp_path / 'b.pmtiles', tmp_path / 'out.pmtiles'
    _archive(a, {1: b'a1', 5: b'a5', 6: b'a6'}, 'region')
    _archive(b, {5: b'b5', 9: b'b9'}, 'resort')
    assert merge_archives([a, b], out) == 4
    with open(out, 'rb') as f:
        r = Reader(MmapSource(f))
        assert r.header()['tile_type'] == TileType.MVT
        assert r.header()['tile_compression'] == Compression.GZIP
        assert r.metadata()['name'] == 'region'
        from tools.build_basemap import tile_entries
        got = {tid: f_bytes for tid, f_bytes in tile_entries(out)}
    assert got == {1: b'a1', 5: b'a5', 6: b'a6', 9: b'b9'}

import json
from datetime import date
from pathlib import Path

import pytest

from pmtiles.reader import MmapSource, Reader
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

from tools.build_basemap import (BasemapUnavailable, basemap_key, build_basemap, choose_build, extract_cmds, footprint,
                                 merge_archives, newest_build, tiles_geojson)
from tools.tilemath import tile_lat, tile_lon

CFG = {"protomaps_build": "20261201", "region_zoom": 7, "detail_zoom": 12, "footprint_pad": 1,
       "region_max_zoom": 10, "resort_max_zoom": 15, "world_max_zoom": 5}
REGION = {(68, 44), (69, 44)}
DETAIL = {(2192, 1437), (2193, 1437)}


def test_basemap_key_stable():
    k = basemap_key(REGION, DETAIL, CFG)
    area, build = k.split('-')
    assert len(area) == 12 and int(area, 16) >= 0 and build == "20261201"
    assert basemap_key(set(reversed(sorted(REGION))), set(DETAIL), dict(CFG)) == k
    assert basemap_key(REGION, DETAIL, {**CFG, "protomaps_build": "20261202"}) == area + "-20261202"
    assert basemap_key(REGION, DETAIL, {**CFG, "resort_max_zoom": 14}) != k
    assert basemap_key(REGION, DETAIL, {**CFG, "world_max_zoom": 4}) != k
    assert basemap_key(REGION, DETAIL | {(2194, 1437)}, CFG) != k


AVAILABLE = {"20261203", "20261209", "20261210"}
SERVED = lambda d: d in AVAILABLE  # noqa: E731


def test_newest_build_is_the_newest_daily_file_that_answers():
    asked = []
    assert newest_build(lambda d: asked.append(d) or SERVED(d), date(2026, 12, 11)) == "20261210"
    assert asked == ["20261211", "20261210"]


def test_newest_build_looks_back_two_weeks_at_most():
    asked = []
    with pytest.raises(BasemapUnavailable, match="14 days"):
        newest_build(lambda d: asked.append(d) or False, date(2026, 12, 11))
    assert len(asked) == 14 and asked[-1] == "20261128"


def test_a_daily_file_is_checked_with_pmtiles_show(monkeypatch):
    import subprocess
    from tools import build_basemap as bm
    seen = []
    def run(cmd, **kw):
        seen.append(cmd)
        return subprocess.CompletedProcess(cmd, 0 if "20261210" in cmd[-1] else 1, "", "")
    monkeypatch.setattr(subprocess, "run", run)
    assert bm._probe_build("20261210") and not bm._probe_build("20261211")
    assert seen[0] == ["pmtiles", "show", "https://build.protomaps.com/20261210.pmtiles"]


def test_a_daily_file_check_that_cannot_run_counts_as_missing(monkeypatch):
    import subprocess
    from tools import build_basemap as bm
    def run(cmd, **kw):
        raise subprocess.TimeoutExpired(cmd, 60)
    monkeypatch.setattr(subprocess, "run", run)
    assert bm._probe_build("20261210") is False


LATEST = {**CFG, "protomaps_build": "latest", "basemap_max_age_days": 90}
NEVER = lambda d: pytest.fail("no daily file may be checked")  # noqa: E731


def test_choose_build_keeps_a_pinned_build():
    assert choose_build(CFG, REGION, DETAIL, None, date(2026, 12, 11), NEVER) == "20261201"


def test_choose_build_reuses_a_young_basemap_for_the_same_area():
    prev = basemap_key(REGION, DETAIL, {**LATEST, "protomaps_build": "20261001"})
    assert choose_build(LATEST, REGION, DETAIL, prev, date(2026, 12, 11), NEVER) == "20261001"


@pytest.mark.parametrize("prev", [
    None,
    "295fb71aa5ac",  # the old key, without a build date
    "zzz-20261201",
])
def test_choose_build_takes_the_newest_without_a_matching_basemap(prev):
    assert choose_build(LATEST, REGION, DETAIL, prev, date(2026, 12, 11), SERVED) == "20261210"


def test_choose_build_refreshes_a_basemap_older_than_the_limit():
    prev = basemap_key(REGION, DETAIL, {**LATEST, "protomaps_build": "20260901"})
    assert choose_build(LATEST, REGION, DETAIL, prev, date(2026, 12, 11), SERVED) == "20261210"


def test_choose_build_for_new_tracks_takes_the_newest():
    prev = basemap_key(REGION, DETAIL, {**LATEST, "protomaps_build": "20261201"})
    assert choose_build(LATEST, REGION, DETAIL | {(2194, 1437)}, prev, date(2026, 12, 11), SERVED) == "20261210"


def test_the_shipped_config_follows_the_newest_build():
    cfg = json.loads((Path(__file__).parent.parent / 'tools' / 'tiles_config.json').read_text())
    assert cfg["protomaps_build"] == "latest" and cfg["basemap_max_age_days"] == 90


def test_extract_cmds(tmp_path):
    cmds = extract_cmds(CFG, tmp_path)
    src = 'https://build.protomaps.com/20261201.pmtiles'
    assert cmds == [
        ['pmtiles', 'extract', src, str(tmp_path / 'region.pmtiles'), f'--region={tmp_path / "region.geojson"}',
         '--minzoom=6', '--maxzoom=10'],
        ['pmtiles', 'extract', src, str(tmp_path / 'detail.pmtiles'), f'--region={tmp_path / "detail.geojson"}',
         '--minzoom=11', '--maxzoom=15'],
        # The whole world at low zoom, so a zoomed-out map is not a few squares on a blank page.
        ['pmtiles', 'extract', src, str(tmp_path / 'world.pmtiles'), '--bbox=-180,-85.05,180,85.05',
         '--maxzoom=5'],
    ]


def test_tiles_geojson_squares():
    gj = tiles_geojson({(2192, 1437)}, 12)
    assert gj['type'] == 'MultiPolygon' and len(gj['coordinates']) == 1
    ring = gj['coordinates'][0][0]
    assert ring[0] == ring[-1]
    lons, lats = [p[0] for p in ring], [p[1] for p in ring]
    assert min(lons) == tile_lon(2192, 12) and max(lons) == tile_lon(2193, 12)
    assert min(lats) == tile_lat(1438, 12) and max(lats) == tile_lat(1437, 12)


def _heat(path: Path, zxys):
    with open(path, 'wb') as f:
        w = Writer(f)
        for tid in sorted(zxy_to_tileid(*t) for t in zxys):
            w.write_tile(tid, b'png' + str(tid).encode())
        w.finalize({'tile_type': TileType.PNG, 'tile_compression': Compression.NONE, 'min_zoom': 7, 'max_zoom': 12,
                    'min_lon_e7': 0, 'min_lat_e7': 0, 'max_lon_e7': 10 ** 7, 'max_lat_e7': 10 ** 7,
                    'center_zoom': 7, 'center_lon_e7': 0, 'center_lat_e7': 0}, {})


def test_footprint_pads_the_tiles_with_tracks(tmp_path):
    heat = tmp_path / 'heat.pmtiles'
    _heat(heat, [(12, 2192, 1437), (12, 2300, 1500), (7, 68, 44)])
    got = footprint(heat, 12, 1)
    assert len(got) == 18
    assert {(x, y) for x in (2191, 2192, 2193) for y in (1436, 1437, 1438)} <= got
    assert (2190, 1437) not in got
    assert footprint(heat, 7, 0) == {(68, 44)}


def test_track_areas_pad_the_detail_wider_than_the_region(tmp_path):
    # The detail area (full basemap and hillshade) reaches two z12 tiles past the tracks, so a wide screen
    # at resort zoom rarely sees where it ends; the region stays one z7 tile around them.
    from tools.build_basemap import track_areas
    heat = tmp_path / 'heat.pmtiles'
    _heat(heat, [(12, 2192, 1437), (7, 68, 44)])
    region, detail = track_areas(heat, {**CFG, 'detail_pad': 2})
    assert region == {(x, y) for x in (67, 68, 69) for y in (43, 44, 45)}
    assert detail == {(x, y) for x in range(2190, 2195) for y in range(1435, 1440)}


def test_the_shipped_config_pads_the_detail_by_two_tiles():
    cfg = json.loads((Path(__file__).parent.parent / 'tools' / 'tiles_config.json').read_text())
    assert cfg['detail_pad'] == 2 and cfg['footprint_pad'] == 1


def test_footprint_clamps_at_the_world_edge(tmp_path):
    heat = tmp_path / 'heat.pmtiles'
    _heat(heat, [(7, 0, 0)])
    assert footprint(heat, 7, 1) == {(0, 0), (1, 0), (0, 1), (1, 1)}


def test_build_basemap_raises_when_the_build_is_gone(tmp_path, monkeypatch):
    import subprocess
    def fail(cmd, **kw):
        raise subprocess.CalledProcessError(1, cmd, output='', stderr='404 Not Found')
    monkeypatch.setattr(subprocess, 'run', fail)
    with pytest.raises(BasemapUnavailable, match='protomaps_build'):
        build_basemap(REGION, DETAIL, CFG, tmp_path / 'b.pmtiles')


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


def test_build_basemap_streams_extract_progress(tmp_path, monkeypatch, capsys):
    """pmtiles prints progress while it downloads; it must reach the CI log live, not at the end."""
    import subprocess
    seen = []

    def run(cmd, **kw):
        seen.append(kw)
        raise subprocess.CalledProcessError(1, cmd)
    monkeypatch.setattr(subprocess, 'run', run)
    with pytest.raises(BasemapUnavailable):
        build_basemap(REGION, DETAIL, CFG, tmp_path / 'b.pmtiles')
    assert seen and not seen[0].get('capture_output') and 'stdout' not in seen[0]
    assert 'region' in capsys.readouterr().out

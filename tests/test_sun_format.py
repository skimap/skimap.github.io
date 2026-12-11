import json
import struct

import numpy as np

from tests.sun_fixture import BIN, EXPECTED, decoded_expected, expected_json, small_resorts
from tools.sun_format import (decode_block, encode_block, quant_aspect, quant_horizon, read_block,
                              read_directory, write_sun, ResortSun)
from tools.sun_horizon import DIRS


def info_of(r):
    return {"name": r.name, "lat": r.lat, "lon": r.lon, "elev": r.elev, "tz": r.tz,
            "trees": r.trees, "bbox": list(r.bbox), "spacing": r.spacing}


def assert_same(a, b):
    for f in ("name", "lat", "lon", "elev", "tz", "trees", "spacing", "names", "edges"):
        assert getattr(a, f) == getattr(b, f), f
    assert tuple(a.bbox) == tuple(b.bbox)
    assert np.array_equal(a.aspect, b.aspect) and np.array_equal(a.horizon, b.horizon)
    assert len(a.lons) == len(b.lons)
    for x, y in ((a.lons, b.lons), (a.lats, b.lats)):
        assert np.all(np.abs(x - y) < 2e-5)


def test_quant_horizon():
    assert [quant_horizon(d) for d in (0, 10.24, 90, -3, 95)] == [0, 20, 180, 0, 180]


def test_quant_aspect():
    assert [quant_aspect(d) for d in (None, 0, 90, 180, 359.9)] == [255, 0, 64, 128, 254]


def test_position_error_under_1_m():
    w, s, e, n = 12.0, 47.0, 12.55, 47.27
    rng = np.random.default_rng(1)
    lons, lats = rng.uniform(w, e, 200), rng.uniform(s, n, 200)
    r = ResortSun("R", 47.1, 12.2, 1000, "UTC", True, 20, (w, s, e, n), [], [(0, -1, 200)],
                  lons, lats, np.zeros(200, np.uint8), np.zeros((200, DIRS), np.uint8))
    d = decode_block(encode_block(r), info_of(r))
    kx, ky = 111195 * np.cos(np.radians(47.1)), 111195
    assert np.all(np.abs(d.lons - lons) * kx <= 1.0)
    assert np.all(np.abs(d.lats - lats) * ky <= 1.0)


def test_block_round_trip_and_size():
    for r in small_resorts():
        payload = encode_block(r)
        (jlen,) = struct.unpack_from("<I", payload, 0)
        assert len(payload) == 4 + jlen + 4 + 37 * len(r.lons)
        assert_same(decode_block(payload, info_of(r)), r)


def test_container_layout(tmp_path):
    resorts = small_resorts()
    data = write_sun(tmp_path / "sun.bin", resorts).read_bytes()
    assert data[:4] == b"SKSN" and data[4] == 1 and data[5:8] == b"\0\0\0"
    d = read_directory(data)
    (dir_len,) = struct.unpack_from("<I", data, 8)
    assert d["blocksStart"] == 12 + dir_len
    assert [e["name"] for e in d["resorts"]] == [r.name for r in resorts]
    assert d["format"] == 1 and d["dirs"] == 32
    expect = 0
    for e, r in zip(d["resorts"], resorts):
        assert e["offset"] == expect
        expect += e["length"]
        assert e["samples"] == len(r.lons)
        assert_same(read_block(data, e), r)
    assert len(data) == d["blocksStart"] + expect


def test_unnamed_edge_and_empty_names():
    r = small_resorts()[0]
    assert (9, -1, 2) in decode_block(encode_block(r), info_of(r)).edges
    e = ResortSun("E", 47.0, 12.0, 0, "UTC", False, 20, (11.9, 46.9, 12.1, 47.1), [], [(3, -1, 1)],
                  np.array([12.0]), np.array([47.0]), np.array([255], np.uint8),
                  np.zeros((1, DIRS), np.uint8))
    d = decode_block(encode_block(e), info_of(e))
    assert d.names == [] and d.edges == [(3, -1, 1)]


def test_golden_fixture_is_current():
    data = BIN.read_bytes()
    got = decoded_expected(data)
    assert got == json.loads(EXPECTED.read_text())
    assert got == json.loads(json.dumps(expected_json(small_resorts())))

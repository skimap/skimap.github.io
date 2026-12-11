"""Fingerprint of a cleaned day: file hash, five-minute start slot, about-100 m cells."""
import hashlib
import math

from day.fingerprint import Fingerprint, fingerprint

M_LAT = 1 / 111_000.0


def result(points, start=1_700_000_000):
    return {"parts": [{"points": points}], "season": "2023-24", "start": start}


def test_same_bytes_same_file_print():
    r = result([(47.0, 12.0, 2000.0, 0)])
    a, b = fingerprint(b"abc", r), fingerprint(b"abc", r)
    assert isinstance(a, Fingerprint)
    assert a.file == b.file == hashlib.sha256(b"abc").hexdigest()
    assert fingerprint(b"abd", r).file != a.file


def test_slot_is_five_minutes():
    fp = fingerprint(b"x", result([(47.0, 12.0, 2000.0, 0)], start=1_700_000_000))
    assert fp.slot == 1_700_000_000 // 300


def test_cells_are_about_100m():
    base = (47.00005, 12.00005, 2000.0, 0)
    near = (47.00005 + 30 * M_LAT * 0.5, 12.00005, 2000.0, 1)  # 15 m north, same cell
    near2 = (47.00005, 12.00005 + 0.0003, 2000.0, 1)  # ~20 m east, same cell
    far = (47.00005 + 300 * M_LAT, 12.00005, 2000.0, 2)
    assert len(fingerprint(b"x", result([base, near, near2])).cells) == 1
    assert len(fingerprint(b"x", result([base, far])).cells) == 2


def test_reexport_keeps_slot_and_cells():
    pts = [(47.0 + i * 0.0004, 12.0 + i * 0.0003, 2000.0 - i, i * 10) for i in range(200)]
    jitter = 3 * M_LAT  # about 3 m
    moved = [(la + (jitter if i % 2 else -jitter), lo, e, t) for i, (la, lo, e, t) in enumerate(pts)]
    a = fingerprint(b"one", result(pts))
    b = fingerprint(b"two", result(moved))
    assert a.slot == b.slot and a.file != b.file
    assert len(a.cells & b.cells) / len(a.cells) >= 0.8

"""Fingerprint of a cleaned day: the file hash and one time-place key per 10 s of the recording."""
import hashlib

from day.fingerprint import Fingerprint, fingerprint

M_LAT = 1 / 111_000.0


def result(points, start=1_700_000_000):
    return {"parts": [{"points": points}], "season": "2023-24", "start": start, "starts": [start]}


def test_same_bytes_same_file_print():
    r = result([(47.0, 12.0, 2000.0, 0)])
    a, b = fingerprint(b"abc", r), fingerprint(b"abc", r)
    assert isinstance(a, Fingerprint)
    assert a.file == b.file == hashlib.sha256(b"abc").hexdigest()
    assert fingerprint(b"abd", r).file != a.file


def test_one_key_per_ten_seconds_the_first_point_in_it():
    pts = [(47.0 + i * M_LAT, 12.0, 2000.0, i * 3) for i in range(10)]  # 0..27 s: buckets of 10 s
    base = 1_700_000_000
    fp = fingerprint(b"x", result(pts, start=base))
    assert len(fp.tp) == 3
    assert len(fingerprint(b"x", result(pts[:1], start=base)).tp) == 1
    # the key of a bucket is its first point: dropping a later point of it changes nothing
    assert fingerprint(b"x", result(pts[:3] + pts[4:], start=base)).tp == fp.tp


def test_times_are_absolute_so_the_same_place_another_day_differs():
    pts = [(47.0, 12.0, 2000.0, 0)]
    a = fingerprint(b"x", result(pts, start=1_700_000_000))
    b = fingerprint(b"x", result(pts, start=1_700_000_000 + 86_400))
    assert not a.tp & b.tp


def test_each_part_counts_from_its_own_start():
    two = {"parts": [{"points": [(47.0, 12.0, 2000.0, 0)]}, {"points": [(47.1, 12.0, 2000.0, 0)]}],
           "season": "s", "start": 1000, "starts": [1000, 5000]}
    one = {"parts": [{"points": [(47.1, 12.0, 2000.0, 0)]}], "season": "s", "start": 5000, "starts": [5000]}
    assert fingerprint(b"x", one).tp <= fingerprint(b"x", two).tp
    assert len(fingerprint(b"x", two).tp) == 2


def test_reexport_with_rounded_coordinates_keeps_most_keys():
    pts = [(47.0 + i * 0.0004, 12.0 + i * 0.0003, 2000.0 - i, i * 10) for i in range(200)]
    rounded = [(round(la, 5), round(lo, 5), e, t) for la, lo, e, t in pts]
    a, b = fingerprint(b"one", result(pts)), fingerprint(b"two", result(rounded))
    assert a.file != b.file
    assert len(a.tp & b.tp) / len(a.tp) >= 0.8

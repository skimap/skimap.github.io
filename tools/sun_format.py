"""The sun.bin container: a JSON directory plus one gzip block per resort.

Layout (little-endian): "SKSN", u8 format, 3 zero bytes, u32 dirLen, JSON directory,
then one gzip(payload) block per resort, offsets relative to 12 + dirLen.
payload = u32 jsonLen | json {"names", "edges"} | u32 n | u16 x[n] | u16 y[n]
          | u8 aspect[n] | u8 horizon[n * DIRS]
"""
import gzip
import json
import struct
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from tools.sun_horizon import DIRS

MAGIC = b"SKSN"
FORMAT = 1
HEADER = 12
FLAT_ASPECT = 255


@dataclass
class ResortSun:
    name: str
    lat: float            # resort point (map_data.json)
    lon: float
    elev: int             # median DEM height of the samples, m
    tz: str
    trees: bool
    spacing: int
    bbox: tuple           # w, s, e, n degrees
    names: list           # run-name table
    edges: list           # (routes.json edge index, name index or -1, sample count)
    lons: np.ndarray      # float64 (n,), sample positions
    lats: np.ndarray
    aspect: np.ndarray    # uint8 (n,)
    horizon: np.ndarray   # uint8 (n, DIRS)


def quant_horizon(deg: float) -> int:
    return int(min(180, max(0, round(deg * 2))))


def quant_aspect(deg) -> int:
    if deg is None:
        return FLAT_ASPECT
    return int(min(254, round((deg % 360) / 360 * 255)))


def _quant_pos(v, lo, hi):
    q = np.round((np.asarray(v, dtype=np.float64) - lo) / (hi - lo) * 65535)
    return np.clip(q, 0, 65535).astype("<u2")


def _dequant_pos(q, lo, hi):
    return lo + q.astype(np.float64) / 65535 * (hi - lo)


def encode_block(r: ResortSun) -> bytes:
    w, s, e, n_ = r.bbox
    n = len(r.lons)
    meta = json.dumps({"names": list(r.names), "edges": [list(map(int, ed)) for ed in r.edges]},
                      separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    horizon = np.ascontiguousarray(r.horizon, dtype=np.uint8).reshape(n, DIRS)
    return b"".join([
        struct.pack("<I", len(meta)), meta, struct.pack("<I", n),
        _quant_pos(r.lons, w, e).tobytes(), _quant_pos(r.lats, s, n_).tobytes(),
        np.asarray(r.aspect, dtype=np.uint8).tobytes(), horizon.tobytes(),
    ])


def decode_block(payload: bytes, info: dict) -> ResortSun:
    (jlen,) = struct.unpack_from("<I", payload, 0)
    meta = json.loads(payload[4:4 + jlen].decode("utf-8"))
    p = 4 + jlen
    (n,) = struct.unpack_from("<I", payload, p)
    p += 4
    x = np.frombuffer(payload, "<u2", n, p); p += 2 * n
    y = np.frombuffer(payload, "<u2", n, p); p += 2 * n
    aspect = np.frombuffer(payload, np.uint8, n, p).copy(); p += n
    horizon = np.frombuffer(payload, np.uint8, n * DIRS, p).reshape(n, DIRS).copy()
    w, s, e, n_ = info["bbox"]
    return ResortSun(
        name=info["name"], lat=info["lat"], lon=info["lon"], elev=info["elev"], tz=info["tz"],
        trees=info["trees"], spacing=info["spacing"], bbox=(w, s, e, n_),
        names=meta["names"], edges=[tuple(ed) for ed in meta["edges"]],
        lons=_dequant_pos(x, w, e), lats=_dequant_pos(y, s, n_), aspect=aspect, horizon=horizon)


def sun_entry(r: ResortSun) -> tuple[dict, bytes]:
    """The directory fields (without offset/length) and the gzip block of one resort."""
    return ({"name": r.name, "lat": float(r.lat), "lon": float(r.lon), "elev": int(r.elev), "tz": r.tz,
             "trees": bool(r.trees), "bbox": [float(v) for v in r.bbox], "spacing": int(r.spacing),
             "samples": len(r.lons)},
            gzip.compress(encode_block(r), 9, mtime=0))


def write_sun(path: Path, resorts: list) -> Path:
    return write_sun_blocks(path, [sun_entry(r) for r in resorts])


def pack_cached(info: dict, block: bytes) -> bytes:
    """u32 info length | info JSON | gzip block (the bucket's cached form of one sun block)."""
    raw = json.dumps(info, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return struct.pack("<I", len(raw)) + raw + block


def unpack_cached(data: bytes) -> tuple[dict, bytes]:
    (n,) = struct.unpack_from("<I", data, 0)
    return json.loads(data[4:4 + n].decode("utf-8")), data[4 + n:]


def write_sun_blocks(path: Path, entries: list) -> Path:
    """The container from (entry fields without offset/length, gzip block) pairs; an empty block is listed
    with length 0 (an area the app knows about, with no sun data yet)."""
    directory_entries, blocks, offset = [], [], 0
    for info, block in entries:
        directory_entries.append({**info, "offset": offset if block else 0, "length": len(block)})
        blocks.append(block)
        offset += len(block)
    directory = json.dumps({"format": FORMAT, "dirs": DIRS, "resorts": directory_entries},
                           separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    path = Path(path)
    path.write_bytes(MAGIC + bytes([FORMAT, 0, 0, 0]) + struct.pack("<I", len(directory))
                     + directory + b"".join(blocks))
    return path


def read_directory(data: bytes) -> dict:
    if data[:4] != MAGIC:
        raise ValueError("not a sun.bin file")
    if data[4] != FORMAT:
        raise ValueError(f"unsupported sun.bin format {data[4]}")
    (dir_len,) = struct.unpack_from("<I", data, 8)
    directory = json.loads(data[HEADER:HEADER + dir_len].decode("utf-8"))
    directory["blocksStart"] = HEADER + dir_len
    return directory


def read_block(data: bytes, entry: dict) -> ResortSun:
    start = read_directory(data)["blocksStart"] + entry["offset"]
    return decode_block(gzip.decompress(data[start:start + entry["length"]]), entry)


def sun_area_bytes(sun_bin: Path) -> dict[str, int]:
    """Resort name -> bytes a phone downloads for it: the 12-byte header, the directory and its block."""
    d = read_directory(Path(sun_bin).read_bytes())
    return {r["name"]: d["blocksStart"] + r["length"] for r in d["resorts"]}

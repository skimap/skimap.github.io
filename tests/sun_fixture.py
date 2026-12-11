"""Golden fixture for sun.bin: `python -m tests.sun_fixture` rewrites both testdata files."""
import json
from pathlib import Path

import numpy as np

from tools.sun_format import ResortSun, _dequant_pos, read_block, read_directory, write_sun

TESTDATA = Path(__file__).resolve().parent.parent / "frontend" / "src" / "sun" / "testdata"
BIN, EXPECTED = TESTDATA / "sun-small.bin", TESTDATA / "sun-small.expected.json"


def _lattice(q, lo, hi) -> np.ndarray:
    """Positions exactly on the u16 grid, so encoding loses nothing and expected == decoded."""
    return _dequant_pos(np.array(q, dtype="<u2"), lo, hi)


def small_resorts() -> list:
    row = [(i * 3) % 40 for i in range(32)]
    horizon = np.array([[(v + k) % 60 for v in row] for k in range(5)], dtype=np.uint8)
    horizon[2, :] = 0
    horizon[2, 16] = 60  # a 30 degree notch (half degrees) due south
    return [
        ResortSun(
            name="Testberg", lat=47.2, lon=12.1, elev=1850, tz="Europe/Vienna", trees=True,
            spacing=20, bbox=(12.0, 47.1, 12.2, 47.3), names=["Panorama"],
            edges=[(7, 0, 3), (9, -1, 2)],
            lons=_lattice([0, 16384, 32768, 49151, 65535], 12.0, 12.2),
            lats=_lattice([0, 16384, 32768, 49151, 65535], 47.1, 47.3),
            aspect=np.array([64, 128, 255, 0, 254], dtype=np.uint8), horizon=horizon),
        ResortSun(
            name="Zweiberg", lat=39.6, lon=-106.4, elev=3100, tz="America/Denver", trees=False,
            spacing=20, bbox=(-106.5, 39.5, -106.3, 39.7), names=["Solo"], edges=[(0, 0, 1)],
            lons=_lattice([32768], -106.5, -106.3), lats=_lattice([32768], 39.5, 39.7),
            aspect=np.array([192], dtype=np.uint8),
            horizon=np.arange(32, dtype=np.uint8).reshape(1, 32)),
    ]


def expected_json(resorts: list) -> dict:
    """Directory fields, names, edges and the decoded samples of each resort (positions at 6 dp)."""
    out = []
    for r in resorts:
        # the directory is what write_sun would emit for this resort
        entry = {"name": r.name, "lat": r.lat, "lon": r.lon, "elev": r.elev, "tz": r.tz,
                 "trees": r.trees, "bbox": list(r.bbox), "spacing": r.spacing, "samples": len(r.lons)}
        out.append({**entry, "names": list(r.names), "edges": [list(e) for e in r.edges],
                    "lons": [round(float(v), 6) for v in r.lons],
                    "lats": [round(float(v), 6) for v in r.lats],
                    "aspect": [int(v) for v in r.aspect],
                    "horizon": [int(v) for v in np.asarray(r.horizon).ravel()]})
    return {"format": 1, "dirs": 32, "resorts": out}


def decoded_expected(data: bytes) -> dict:
    """expected_json of what a reader decodes from `data` (positions as decoded, so quantised)."""
    d = read_directory(data)
    return expected_json([read_block(data, e) for e in d["resorts"]])


def main() -> None:
    TESTDATA.mkdir(parents=True, exist_ok=True)
    write_sun(BIN, small_resorts())
    EXPECTED.write_text(json.dumps(decoded_expected(BIN.read_bytes()), indent=1) + "\n")


if __name__ == "__main__":
    main()

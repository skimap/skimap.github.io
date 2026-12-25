"""Descent vectors, heat raster archive and the per-descent stats file.

    python -m tools.build_vectors OUT_DIR [RENDERER]
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from tools.pack_pmtiles import pack

REPO = Path(__file__).resolve().parent.parent
POINTS_NAME = 'points.csv'
# In every published archive: whose data it is and under which licence (DATA-LICENSE.md).
CREDIT = '© siterkep.hu, © OpenStreetMap contributors, ODbL 1.0'
DEFAULT_RENDERER = REPO / 'ski_renderer' / 'target' / 'release' / 'ski_renderer'


def tippecanoe_cmd(pieces: Path, descents: Path, out: Path) -> list[str]:
    """The vector demo's settings: zoom 6-15, light simplification, no tile size limit."""
    return ['tippecanoe', '-Z6', '-z15',
            '-L', f'pieces:{pieces}', '-L', f'descents:{descents}',
            f'--attribution={CREDIT}', '--simplification=4', '--no-tile-size-limit', '-B', '6',
            '-o', str(out), '--force', '--quiet']


def mark_uploaded(descents: list[dict]) -> list[dict]:
    """Visitors' uploaded parts carry no real date: null it for records whose file starts with day-."""
    for d in descents:
        if str(d.get('file', '')).startswith('day-'):
            d['date'] = None
    return descents


def for_phones(descents: Path, out: Path) -> Path:
    """descents.json without the height profiles: the build needs them, the app never read them, and they were four
    fifths of what every phone downloads at the start."""
    rows = [{k: v for k, v in d.items() if k != 'prof'} for d in json.loads(descents.read_text(encoding='utf-8'))]
    out.write_text(json.dumps(rows, separators=(',', ':')), encoding='utf-8')
    return out


def build_vectors(out_dir: Path, renderer: Path, input_dir: Path | None = None) -> dict[str, Path]:
    """Run the renderer once and return tracks.pmtiles, descents.json and heat.pmtiles.

    points.csv is also written to out_dir but is not part of the returned (published) dict."""
    if not Path(renderer).is_file():
        sys.exit(f'{renderer} is missing: cargo build --release --manifest-path ski_renderer/Cargo.toml')
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp_name:
        tmp = Path(tmp_name)
        pieces = tmp / 'pieces.geojson'
        cmd = [str(renderer), '--output', str(tmp / 'tiles'), '--layers', 'heat',
               '--export-geojson', str(pieces)]
        if input_dir is not None:
            cmd[1:1] = ['--input', str(input_dir)]
        subprocess.run(cmd, check=True)
        out = {'tracks': out_dir / 'tracks.pmtiles',
               'descents': out_dir / 'descents.json',
               'heat': out_dir / 'heat.pmtiles'}
        pack(tmp / 'tiles' / 'heat', out['heat'])
        descents = Path(f'{pieces}.descents.geojson')
        # tippecanoe writes its command line into the archive: relative names, or the temp and output
        # folders would give every build new bytes, and phones would load the tracks again
        subprocess.run(tippecanoe_cmd(Path(pieces.name), Path(descents.name), Path('tracks.pmtiles')),
                       cwd=tmp, check=True)
        shutil.move(tmp / 'tracks.pmtiles', out['tracks'])
        stats = mark_uploaded(json.loads(Path(f'{pieces}.descents.json').read_text()))
        out['descents'].write_text(json.dumps(stats, separators=(',', ':')), encoding='utf-8')
        shutil.copy(f'{pieces}.points.csv', out_dir / POINTS_NAME)
    return out


if __name__ == '__main__':
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    build_vectors(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) == 3 else DEFAULT_RENDERER)

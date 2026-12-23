"""A folder cache that lasts between builds: a result under the fingerprint of everything it was made from.

An entry is ROOT/kind/key with its files and, written last, `done`, which lists them with their sizes. An
entry without it, or whose files do not agree with it, is a miss. Nothing in it is a pickle."""
import functools
import hashlib
import json
import os
import shutil
import sys
import tempfile
from importlib import metadata
from pathlib import Path
from typing import Callable

import numpy as np

REPO = Path(__file__).resolve().parent.parent
DONE = 'done'
SOURCES = ('tools/**/*.py', 'day/resorts.*', 'ski_renderer/src/**/*', 'ski_renderer/Cargo.toml')
ARITHMETIC = ('NPY_DISABLE_CPU_FEATURES', 'OPENBLAS_CORETYPE')  # which loops numpy and OpenBLAS pick


def digest(*parts) -> str:
    """sha256 over str, bytes, numpy arrays and JSON-able values, each with its kind and length."""
    h = hashlib.sha256()
    for p in parts:
        if isinstance(p, np.ndarray):
            kind, data = f'a{p.dtype.str}{p.shape}', p.tobytes()
        elif isinstance(p, bytes):
            kind, data = 'b', p
        elif isinstance(p, str):
            kind, data = 's', p.encode()
        else:
            kind, data = 'j', json.dumps(p, sort_keys=True, separators=(',', ':')).encode()
        h.update(f'{kind}:{len(data)}:'.encode())
        h.update(data)
    return h.hexdigest()


@functools.lru_cache(maxsize=None)
def code_key() -> str:
    """Everything that could make the same input come out otherwise: the code, the installed packages,
    Python and the arithmetic settings."""
    files = sorted({f for pattern in SOURCES for f in REPO.glob(pattern) if f.is_file() and f.suffix != '.pyc'})
    parts = [list(sys.version_info[:2]), [os.environ.get(k) for k in ARITHMETIC],
             sorted(f'{d.metadata["Name"]}=={d.version}' for d in metadata.distributions())]
    for f in files:
        parts += [f.relative_to(REPO).as_posix(), f.read_bytes()]
    return digest(*parts)


def _files(folder: Path) -> dict[str, Path]:
    return {f.relative_to(folder).as_posix(): f for f in folder.rglob('*') if f.is_file() and f != folder / DONE}


def _whole(entry: Path) -> bool:
    try:
        listed = json.loads((entry / DONE).read_text())
        return listed == {name: f.stat().st_size for name, f in _files(entry).items()}
    except (OSError, ValueError):
        return False


class StageCache:
    """compare: never hit, so that everything is computed again and check() tells what came out otherwise."""

    def __init__(self, root: Path, compare: bool = False):
        self.root, self.compare = Path(root), compare
        self.differences: list[str] = []
        self._used: set[Path] = set()

    def get(self, kind: str, key: str) -> Path | None:
        """The folder of a finished entry, marked used."""
        entry = self.root / kind / key
        if self.compare or not _whole(entry):
            return None
        self._used.add(entry)
        return entry

    def put(self, kind: str, key: str, fill: Callable[[Path], None]) -> Path:
        entry = self.root / kind / key
        entry.parent.mkdir(parents=True, exist_ok=True)
        tmp = Path(tempfile.mkdtemp(prefix='.tmp-', dir=entry.parent))
        try:
            fill(tmp)
            (tmp / DONE).write_text(json.dumps({name: f.stat().st_size for name, f in _files(tmp).items()}))
            shutil.rmtree(entry, ignore_errors=True)
            tmp.rename(entry)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)  # gone already after the rename
        self._used.add(entry)
        return entry

    def check(self, kind: str, key: str, fresh: Path, label: str) -> None:
        """With compare: note where the cached entry differs from the folder computed just now."""
        entry = self.root / kind / key
        if not self.compare or not _whole(entry):
            return
        self._used.add(entry)
        old, new = _files(entry), _files(fresh)
        differ = sorted(n for n in old.keys() | new.keys()
                        if n not in old or n not in new or old[n].read_bytes() != new[n].read_bytes())
        if differ:
            self.differences.append(f'{kind} {label}: {", ".join(differ)}')

    def sweep(self) -> int:
        """Remove the entries this build did not get, put or check; returns how many."""
        gone = [e for e in self.root.glob('*/*') if e.is_dir() and e not in self._used]
        for e in gone:
            shutil.rmtree(e, ignore_errors=True)
        return len(gone)

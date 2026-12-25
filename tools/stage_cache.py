"""A folder cache that lasts between builds: a result under the fingerprint of everything it was made from.

An entry is ROOT/kind/key with its files and, written last, `done`, which lists them with their sizes. An
entry without it, or whose files do not agree with it, is a miss. Nothing in it is a pickle."""
import ast
import functools
import gzip
import hashlib
import inspect
import json
import os
import shutil
import subprocess
import sys
import tempfile
from importlib import metadata
from pathlib import Path
from typing import Callable

import numpy as np
from pmtiles.reader import MmapSource, all_tiles

REPO = Path(__file__).resolve().parent.parent
DONE = 'done'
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


def tippecanoe_version() -> str | None:
    try:
        return subprocess.run(['tippecanoe', '--version'], capture_output=True, text=True).stderr.strip()
    except OSError:
        return None


def _module_file(name: str) -> Path | None:
    """The file of a module of this repository; None for any other."""
    p = REPO.joinpath(*name.split('.'))
    return next((f for f in (p.with_suffix('.py'), p / '__init__.py') if f.is_file()), None)


def _imported(tree: ast.AST, package: str) -> set[str]:
    """Every module name an import anywhere in the file can mean; `from a import b` gives a and a.b."""
    names = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(a.name for a in node.names)
        elif isinstance(node, ast.ImportFrom):
            base = node.module or ''
            if node.level:
                up = package.split('.')[:len(package.split('.')) - node.level + 1]
                base = '.'.join([*up, *filter(None, [base])])
            names.update([base, *(f'{base}.{a.name}' for a in node.names)])
    return names


def sources_of(*modules: str) -> list[Path]:
    """The repository's files that these modules run: they, what they import however far down, the packages
    around those, and the .json of the same name beside one (day/resorts.json)."""
    found: dict[str, Path] = {}
    todo = list(modules)
    while todo:
        name = todo.pop()
        file = _module_file(name)
        if file is None or name in found:
            if file is None and name in modules:
                raise ModuleNotFoundError(name)
            continue
        found[name] = file
        package = name if file.name == '__init__.py' else name.rpartition('.')[0]
        todo += filter(None, [name.rpartition('.')[0], *_imported(ast.parse(file.read_bytes()), package)])
    beside = {f.with_suffix('.json') for f in found.values()}
    return sorted({*found.values(), *(f for f in beside if f.is_file())})


@functools.lru_cache(maxsize=None)
def code_key(*parts_of: str | Callable) -> str:
    """Everything that could make the same input of a stage come out otherwise: the files that the modules
    named here run, the text of the functions given here, the installed packages, Python, tippecanoe and the
    arithmetic settings. What a stage is handed (the terrain model, say) is not found by its imports: name it."""
    parts = [list(sys.version_info[:2]), [os.environ.get(k) for k in ARITHMETIC], tippecanoe_version(),
             sorted(f'{d.metadata["Name"]}=={d.version}' for d in metadata.distributions()),
             [inspect.getsource(f) for f in parts_of if callable(f)]]
    for f in sources_of(*(m for m in parts_of if isinstance(m, str))):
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


def _content(path: Path):
    """What two results are compared by: an archive's decoded tiles (what it shows, whatever its metadata
    and compression), otherwise the bytes."""
    if path.suffix == '.pmtiles':
        try:
            with open(path, 'rb') as f:
                return sorted((tile, hashlib.sha256(gzip.decompress(d) if d[:2] == b'\x1f\x8b' else d).digest())
                              for tile, d in all_tiles(MmapSource(f)))
        except Exception:  # not an archive after all
            pass
    return path.read_bytes()


def watch(dem, gaps: list):
    """`dem`, noting in `gaps` a read that did not give every height (a cell the bucket denies looks like
    sea): a result made with such a hole must not be kept. None stays None."""
    if dem is None:
        return None

    def read(lon, lat):
        try:
            h = dem(lon, lat)
        except Exception:
            gaps.append(True)
            raise
        if np.shape(h) != np.shape(lon) or not np.isfinite(h).all():
            gaps.append(True)
        return h
    return read


class StageCache:
    """compare: never hit, so that everything is computed again and check() tells what came out otherwise."""

    def __init__(self, root: Path, compare: bool = False):
        self.root, self.compare = Path(root), compare
        self.differences: list[str] = []
        self._used: set[Path] = set()
        self._finished: set[str] = set()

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
                        if n not in old or n not in new or _content(old[n]) != _content(new[n]))
        if differ:
            self.differences.append(f'{kind} {label}: {", ".join(differ)}')
            print(f'cache differs: {self.differences[-1]}', file=sys.stderr, flush=True)

    def keep(self, kind: str, key: str, fill: Callable[[Path], None], label: str) -> None:
        """put, and with compare first hold the new result against the old entry. A disk that fails (full,
        say) costs only the cache, never the result the caller has."""
        def filled(folder: Path):
            fill(folder)
            self.check(kind, key, folder, label)

        try:
            self.put(kind, key, filled)
        except OSError as e:
            print(f'warning: {kind} {label} not kept in the cache: {type(e).__name__}: {e}', file=sys.stderr)

    def finished(self, kind: str) -> None:
        """This build got as far as using the cache for every result of this kind."""
        self._finished.add(kind)

    def for_worker(self) -> 'StageCache':
        """The same folder for a stage in another process; give what comes back from there to take_over."""
        return StageCache(self.root, self.compare)

    def take_over(self, worker: 'StageCache') -> None:
        """What a worker used, finished and found different counts as this build's."""
        self._used |= worker._used
        self._finished |= worker._finished
        self.differences += worker.differences

    def sweep(self) -> int:
        """Remove the entries this build did not get, put or check, of the kinds it finished (a stage that
        failed or was skipped keeps its entries); returns how many."""
        gone = [e for e in self.root.glob('*/*')
                if e.is_dir() and e.parent.name in self._finished and e not in self._used]
        for e in gone:
            shutil.rmtree(e, ignore_errors=True)
        return len(gone)


def _copy(files: dict[str, Path], folder: Path) -> None:
    for name, f in files.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, folder / name)


def cached_stage(cache: StageCache | None, kind: str, key: str | None, folder: Path, names: list[str],
                 run: Callable[[], object], label: str = '') -> dict[str, Path]:
    """A whole stage out of the cache: `names` are the files (or glob patterns) it leaves in `folder`.
    A hit copies them there; otherwise run() writes them and they are kept, unless it returns False.
    Without a cache or a key it only runs. Returns {name: path} of the files that are there."""
    def found() -> dict[str, Path]:
        return {f.relative_to(folder).as_posix(): f for n in names for f in sorted(folder.glob(n))}

    if cache is None or key is None:
        run()
        return found()
    entry = cache.get(kind, key)
    if entry is not None:
        try:
            _copy(_files(entry), folder)
        except OSError as e:
            print(f'warning: {kind} not copied from the cache: {type(e).__name__}: {e}', file=sys.stderr)
        else:
            cache.finished(kind)
            print(f'{kind}: from the cache')
            return found()
    kept = run() is not False
    out = found()
    if kept:
        cache.keep(kind, key, lambda d: _copy(out, d), label or key[:12])
    cache.finished(kind)
    return out

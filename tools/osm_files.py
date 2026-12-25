"""OpenSkiMap's files kept in a folder and downloaded again only when they changed.

FOLDER/<name>.gz is the file and FOLDER/<name>.etag holds its size and the server's ETag for it, there
only when the copy is known to be whole. While the file has that size the next request sends the ETag,
and a 304 keeps the copy."""
import gzip
import os
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from urllib.error import HTTPError

try:  # run as a script (tools/ is on the path) or imported as tools.osm_files
    from geojson_stream import iter_features
except ImportError:
    from tools.geojson_stream import iter_features

ENV = 'SKIMAP_OSM_DIR'
AGENT = {'User-Agent': 'skimap-fetch-runs/1.0'}


def env_folder() -> Path | None:
    return Path(os.environ[ENV]) if os.environ.get(ENV) else None


def _paths(url: str, folder: Path) -> tuple[Path, Path]:
    name = url.rstrip('/').rsplit('/', 1)[-1]
    return Path(folder) / f'{name}.gz', Path(folder) / f'{name}.etag'


def etag(url: str, folder: Path) -> str | None:
    """The ETag of the copy in the folder; None when there is none, or the copy is not the size it was."""
    body, tag = _paths(url, folder)
    try:
        size, _, value = tag.read_text().partition('\n')
        return value if value and size == str(body.stat().st_size) else None
    except (OSError, ValueError):
        return None


TRIES, PAUSE_S = 3, 10


def retried(what):
    """what(), tried again after a pause when the network or the server fails (not when the answer is a refusal)."""
    for left in range(TRIES - 1, -1, -1):
        try:
            return what()
        except OSError as e:
            if not left or isinstance(e, HTTPError) and e.code < 500 and e.code != 429:
                raise
            print(f'download failed ({type(e).__name__}), trying again in {PAUSE_S} s', file=sys.stderr)
            time.sleep(PAUSE_S)


def fetch(url: str, folder: Path, timeout=120) -> Path:
    """The current file as folder/<name>.gz. A request that keeps failing raises and leaves the old copy."""
    return retried(lambda: _fetch(url, folder, timeout))


def _fetch(url: str, folder: Path, timeout) -> Path:
    body, tag = _paths(url, folder)
    body.parent.mkdir(parents=True, exist_ok=True)
    have = etag(url, folder)
    headers = {**AGENT, **({'If-None-Match': have} if have else {})}
    try:
        response = urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout)
    except HTTPError as e:
        if e.code == 304 and have:
            return body
        raise
    with response:
        length = response.headers.get('Content-Length')
        fd, name = tempfile.mkstemp(prefix='.tmp-', dir=body.parent)
        tmp = Path(name)
        try:
            got = 0
            with os.fdopen(fd, 'wb') as raw, gzip.GzipFile(fileobj=raw, mode='wb', compresslevel=1) as out:
                while chunk := response.read(1 << 20):  # a chunked body that stops early raises here
                    out.write(chunk)
                    got += len(chunk)
            if length is not None and got != int(length):
                raise OSError(f'{url}: the download stopped after {got} of {length} bytes')
            # without a length or chunks a cut-off body looks like a whole one: never ask "changed?" about it
            whole = length is not None or response.headers.get('Transfer-Encoding', '').lower() == 'chunked'
            new = response.headers.get('ETag') if whole else None
            tag.unlink(missing_ok=True)  # never an old tag beside a new file
            tmp.replace(body)
            if new:
                tag.write_text(f'{body.stat().st_size}\n{new}')
        finally:
            tmp.unlink(missing_ok=True)
    return body


def open_features(path: Path):
    """The features of a kept file, one at a time."""
    with gzip.open(path) as f:
        yield from iter_features(f)


def features(url: str, folder: Path | None, headers: dict = AGENT):
    """The features of the file at `url`: kept in `folder`, or without one streamed."""
    if folder is not None:
        yield from open_features(fetch(url, folder))
        return
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers)) as r:
        yield from iter_features(r)

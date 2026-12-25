import gzip
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError

import pytest

from tools import osm_files


def collection(*ids) -> bytes:
    return json.dumps({'type': 'FeatureCollection', 'features': [{'type': 'Feature', 'id': i} for i in ids]}).encode()


class Feed:
    """A local OpenSkiMap: files by path, each with an ETag unless it is None; `cut` sends half a body."""

    def __init__(self):
        self.files: dict[str, tuple[bytes, str | None]] = {}
        self.cut = self.unsized = False
        self.log: list[tuple[str, int]] = []  # (path, status) of every request
        feed = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                name = self.path.lstrip('/')
                body, etag = feed.files.get(name, (None, None))
                status = 404 if body is None else 304 if etag and self.headers['If-None-Match'] == etag else 200
                feed.log.append((name, status))
                self.send_response(status)
                if etag:
                    self.send_header('ETag', etag)
                if status == 200:
                    if not feed.unsized:
                        self.send_header('Content-Length', str(len(body)))
                    self.end_headers()
                    self.wfile.write(body[:len(body) // 2] if feed.cut else body)
                else:
                    self.end_headers()

            def log_message(self, *a):
                pass

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def url(self, name: str) -> str:
        return f'http://127.0.0.1:{self.server.server_address[1]}/{name}'


@pytest.fixture
def feed(monkeypatch):
    for k in ('http_proxy', 'HTTP_PROXY', 'all_proxy', 'ALL_PROXY'):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv('no_proxy', '127.0.0.1')
    f = Feed()
    yield f
    f.server.shutdown()
    f.server.server_close()


def ids(path):
    return [f['id'] for f in osm_files.open_features(path)]


def test_downloads_then_asks_whether_it_changed(feed, tmp_path):
    feed.files['runs.geojson'] = (collection(1, 2), '"a"')
    path = osm_files.fetch(feed.url('runs.geojson'), tmp_path)
    assert path == tmp_path / 'runs.geojson.gz' and ids(path) == [1, 2]
    assert osm_files.etag(feed.url('runs.geojson'), tmp_path) == '"a"'
    before = path.stat().st_mtime_ns
    assert osm_files.fetch(feed.url('runs.geojson'), tmp_path).stat().st_mtime_ns == before
    feed.files['runs.geojson'] = (collection(3), '"b"')
    assert ids(osm_files.fetch(feed.url('runs.geojson'), tmp_path)) == [3]
    assert [s for _, s in feed.log] == [200, 304, 200]
    assert osm_files.etag(feed.url('runs.geojson'), tmp_path) == '"b"'


@pytest.mark.parametrize('unsized', [False, True])
def test_a_body_cut_off_leaves_the_old_copy_and_its_etag(feed, tmp_path, unsized):
    feed.files['runs.geojson'] = (collection(1, 2), '"a"')
    path = osm_files.fetch(feed.url('runs.geojson'), tmp_path)
    old = path.read_bytes()
    feed.files['runs.geojson'] = (collection(*range(100)), '"b"')
    feed.cut, feed.unsized = True, unsized
    if not unsized:
        with pytest.raises(OSError):
            osm_files.fetch(feed.url('runs.geojson'), tmp_path)
        assert path.read_bytes() == old and osm_files.etag(feed.url('runs.geojson'), tmp_path) == '"a"'
        assert sorted(p.name for p in tmp_path.iterdir()) == ['runs.geojson.etag', 'runs.geojson.gz']
    else:  # nothing says how long it should be: never to be trusted with an ETag
        osm_files.fetch(feed.url('runs.geojson'), tmp_path)
        assert osm_files.etag(feed.url('runs.geojson'), tmp_path) is None


@pytest.mark.parametrize('damage', ['cut gz', 'no size kept'])
def test_a_copy_that_is_not_the_size_it_was_is_downloaded_again(feed, tmp_path, damage):
    feed.files['runs.geojson'] = (collection(1, 2), '"a"')
    path = osm_files.fetch(feed.url('runs.geojson'), tmp_path)
    if damage == 'cut gz':
        path.write_bytes(path.read_bytes()[:-9])
    else:
        (tmp_path / 'runs.geojson.etag').write_text('"a"')
    assert osm_files.etag(feed.url('runs.geojson'), tmp_path) is None
    assert ids(osm_files.fetch(feed.url('runs.geojson'), tmp_path)) == [1, 2]
    assert [s for _, s in feed.log] == [200, 200]
    assert osm_files.etag(feed.url('runs.geojson'), tmp_path) == '"a"'


def test_without_an_etag_it_downloads_every_time(feed, tmp_path):
    feed.files['runs.geojson'] = (collection(1), '"a"')
    osm_files.fetch(feed.url('runs.geojson'), tmp_path)
    feed.files['runs.geojson'] = (collection(2), None)
    for _ in range(2):
        assert ids(osm_files.fetch(feed.url('runs.geojson'), tmp_path)) == [2]
    assert [s for _, s in feed.log] == [200, 200, 200]
    assert osm_files.etag(feed.url('runs.geojson'), tmp_path) is None


def test_a_failed_request_raises_though_there_is_a_copy(feed, tmp_path):
    feed.files['runs.geojson'] = (collection(1), '"a"')
    osm_files.fetch(feed.url('runs.geojson'), tmp_path)
    del feed.files['runs.geojson']
    with pytest.raises(URLError):
        osm_files.fetch(feed.url('runs.geojson'), tmp_path)


def test_file_urls_work(tmp_path):
    src = tmp_path / 'src' / 'runs.geojson'
    src.parent.mkdir()
    src.write_bytes(collection(7))
    path = osm_files.fetch(src.as_uri(), tmp_path / 'osm')
    assert ids(path) == [7] and osm_files.etag(src.as_uri(), tmp_path / 'osm') is None
    assert gzip.decompress(path.read_bytes()) == collection(7)


def test_a_download_is_tried_again_unless_it_is_refused():
    from tools import osm_files
    calls = []

    def failing(error):
        def what():
            calls.append(1)
            raise error
        return what
    with pytest.raises(OSError):
        osm_files.retried(failing(OSError('reset')))
    assert len(calls) == osm_files.TRIES
    calls.clear()
    with pytest.raises(HTTPError):
        osm_files.retried(failing(HTTPError('u', 404, 'gone', {}, None)))
    assert len(calls) == 1

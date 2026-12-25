import json
import urllib.error

import pytest

from tools.check_tiles_live import check

GOOD = {'version': '20261206-1200-abc1234', 'tracks': 'v/x/tracks.pmtiles', 'descents': 'v/x/descents.json',
        'glyphs': 'assets/fonts/{fontstack}/{range}.pbf', 'sprite': 'assets/sprites/v4/light'}


def _fetch(body=None, error=None):
    def fetch(url):
        assert url == 'https://tiles.example/latest.json'
        if error:
            raise error
        return body
    return fetch


def test_a_published_manifest_passes():
    assert check('https://tiles.example/', _fetch(json.dumps(GOOD).encode())) == GOOD['version']


@pytest.mark.parametrize('body', [b'', b'<html>not found</html>', json.dumps({'version': 'v'}).encode()])
def test_a_missing_or_partial_manifest_fails(body):
    with pytest.raises(SystemExit, match='latest.json'):
        check('https://tiles.example', _fetch(body))


def test_no_bucket_yet_fails():
    err = urllib.error.HTTPError('https://tiles.example/latest.json', 404, 'Not Found', {}, None)
    with pytest.raises(SystemExit, match='404'):
        check('https://tiles.example', _fetch(error=err))


def test_the_request_does_not_look_like_a_bare_script():
    """Cloudflare's bot check answers 403 to Python's default User-Agent."""
    from tools.check_tiles_live import _fetch
    seen = []

    class Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return json.dumps(GOOD).encode()

    def opener(req, timeout=None):
        seen.append(req)
        return Resp()
    assert json.loads(_fetch('https://tiles.example/latest.json', opener)) == GOOD
    ua = seen[0].get_header('User-agent')
    assert ua and not ua.startswith('Python-urllib')


def test_a_refusal_shows_what_cloudflare_said():
    import io
    err = urllib.error.HTTPError('https://tiles.example/latest.json', 403, 'Forbidden', {},
                                 io.BytesIO(b'error code: 1010'))
    with pytest.raises(SystemExit, match='1010'):
        check('https://tiles.example', _fetch(error=err))


def test_the_sites_list_of_ski_areas_comes_from_the_map(tmp_path):
    from tools.check_tiles_live import write_ski_areas
    out = tmp_path / 'public' / 'map_data.json'
    files = {'https://t.example/latest.json': {**GOOD, 'skiareas': 'v/x/map_data.json'},
             'https://t.example/v/x/map_data.json': {'ski_areas': {'Kaprun': [47.2, 12.7]}}}

    def fetch(url):
        return json.dumps(files[url]).encode()
    assert write_ski_areas('https://t.example/', out, fetch)
    assert json.loads(out.read_text()) == {'ski_areas': {'Kaprun': [47.2, 12.7]}}
    out.unlink()
    for broken in ({'ski_areas': {}}, {'ski_areas': {'Kaprun': None}}, []):
        files['https://t.example/v/x/map_data.json'] = broken
        assert not write_ski_areas('https://t.example', out, fetch) and not out.exists()
    files['https://t.example/latest.json'] = GOOD  # a map from before the list
    assert not write_ski_areas('https://t.example', out, fetch)

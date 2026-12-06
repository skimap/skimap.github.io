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

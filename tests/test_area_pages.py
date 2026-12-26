import json
from pathlib import Path

import pytest

from tools.area_pages import area_page, known_runs, live_pictures, live_resorts, texts, write_pages
from tools.area_pictures import made_from, todo, upload
from tools.upload_r2 import LocalClient

INDEX = (Path(__file__).parent.parent / 'frontend' / 'index.html').read_text(encoding='utf-8')
RUN = {'name': '1', 'signed': 0, 'len': 900, 'avg': 12, 'max': 30, 'sections': 4, 'steeper': 0, 'rec': 2, 'at': 'abc-1', 'c': [12.0, 47.0]}
GARDENA = {'id': 'a', 'slug': 'val-gardena', 'name': 'Val "Gardena", Gröden', 'box': [11.7, 46.5, 11.8, 46.6], 'runs': [RUN, RUN]}
SAALBACH = {'id': 'b', 'slug': 'skicircus-saalbach', 'short': 'saalbach', 'name': 'Skicircus Saalbach', 'box': [12.6, 47.3, 12.8, 47.5], 'runs': [RUN]}


def test_a_page_names_its_area_for_programs_that_run_no_script():
    page = area_page(INDEX, GARDENA, 'https://tiles.example/t/val-gardena.jpg')
    title, text = texts(GARDENA)
    assert title == 'Val "Gardena": milyen meredek valójában?' and text.startswith('2 pálya ')
    quoted = title.replace('"', '&quot;')
    assert f'<title>{quoted}</title>' in page and f'<meta property="og:title" content="{quoted}" />' in page
    assert f'<meta name="description" content="{text}" />' in page and f'<meta property="og:description" content="{text}" />' in page
    assert '<meta property="og:url" content="https://siterkep.hu/t/val-gardena/" />' in page
    assert '<link rel="canonical" href="https://siterkep.hu/t/val-gardena/" />' in page
    assert '<meta property="og:image" content="https://tiles.example/t/val-gardena.jpg" />' in page
    assert 'src="./' not in page and 'href="./' not in page  # they would be looked for under /t/
    assert "'?terep='" in page  # the script that opens the area


def test_a_link_counts_the_runs_as_the_app_does():
    # knownRuns in frontend/src/resort/resorts.ts: one of the four is missing, one is recorded under the name beside it
    area = {**GARDENA, 'marked': 4, 'missing': [{'name': '3', 'signed': 1, 'c': [11.7, 46.5]}], 'beside': [0]}
    assert known_runs(area) == 3
    assert texts(area)[1].startswith('3 pálya ') and todo([area], {})[0]['runs'] == 3
    assert known_runs({**GARDENA, 'marked': 21}) == 2  # a lift pass: what is missing is not said
    assert made_from(area) != made_from({**area, 'marked': 5})  # the number is on the picture


def test_without_a_picture_the_general_one_stays():
    assert '<meta property="og:image" content="https://siterkep.hu/share.jpg" />' in area_page(INDEX, GARDENA, None)


def test_a_changed_index_does_not_pass_unnoticed():
    with pytest.raises(ValueError, match='og:title'):
        area_page(INDEX.replace('og:title', 'og:other'), GARDENA, None)


def test_every_area_has_its_pages_and_a_place_in_the_list(tmp_path):
    (tmp_path / 'index.html').write_text(INDEX, encoding='utf-8')
    bad = {**GARDENA, 'slug': '../x'}
    assert write_pages(tmp_path, [GARDENA, SAALBACH, bad], {'saalbach': 'x'}, 'https://tiles.example/') == 2
    assert sorted(p.name for p in (tmp_path / 't').iterdir()) == ['saalbach', 'skicircus-saalbach', 'val-gardena']
    both = [(tmp_path / 't' / a / 'index.html').read_text(encoding='utf-8') for a in ('saalbach', 'skicircus-saalbach')]
    assert both[0] == both[1] and 'content="https://tiles.example/t/saalbach.jpg"' in both[0]
    sitemap = (tmp_path / 'sitemap.xml').read_text()
    assert sitemap.count('<loc>') == 3 and 'https://siterkep.hu/t/saalbach/' in sitemap and 'skicircus' not in sitemap
    assert 'sitemap.xml' in (tmp_path / 'robots.txt').read_text()


def test_the_lists_come_from_the_live_map():
    files = {'latest.json': {'resorts': 'v/1/resorts.json'}, 'v/1/resorts.json': {'format': 1, 'resorts': [GARDENA]}}

    def fetch(url):
        return json.dumps(files[url.removeprefix('https://tiles.example/')]).encode()

    assert live_resorts('https://tiles.example', fetch) == [GARDENA]
    assert live_pictures('https://tiles.example', fetch) == {}  # none made yet


def test_only_an_area_that_looks_different_gets_a_new_picture():
    moved = {**GARDENA, 'runs': [{**RUN, 'at': 'def-7'}, RUN]}
    assert made_from(moved) == made_from(GARDENA)  # the next build's names for the same slopes
    known = {'val-gardena': made_from(GARDENA), 'saalbach': made_from(SAALBACH)}
    assert todo([GARDENA, SAALBACH], known) == []
    steeper = {**SAALBACH, 'runs': [{**RUN, 'avg': 13}]}
    assert [(r['address'], r['runs']) for r in todo([GARDENA, steeper], known)] == [('saalbach', 1)]


def test_the_list_names_only_pictures_that_were_made(tmp_path):
    made, bucket = tmp_path / 'made', tmp_path / 'bucket'
    made.mkdir()
    client = LocalClient(bucket)
    rows = todo([GARDENA, SAALBACH], {})
    (made / 'saalbach.jpg').write_bytes(b'jpg')
    assert upload(client, 'b', rows, made) == 1
    assert (bucket / 't' / 'saalbach.jpg').read_bytes() == b'jpg'
    (made / 'val-gardena.jpg').write_bytes(b'jpg')
    assert upload(client, 'b', rows[:1], made) == 1
    assert json.loads((bucket / 't' / 'pictures.json').read_text()) == {r['address']: r['from'] for r in rows}

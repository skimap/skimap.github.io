import html
import json
import re
from pathlib import Path

import pytest

from tools.area_pages import area_page, english, known_runs, live_pictures, live_places, live_resorts, shown_name, texts, write_english, write_pages
from tools.area_pictures import jobs, made_from, put_into_list, share, todo, upload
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


def test_with_en_at_the_end_the_preview_is_in_english(tmp_path):
    start = english(INDEX)
    page = area_page(start, GARDENA, 'https://tiles.example/t/en/val-gardena.jpg', 'en')
    title, text = texts(GARDENA, 'en')
    assert (title, text) == ('Val "Gardena": how steep is it really?', 'Measured steepness of 2 runs on a map, from recorded ski days.')
    for name, value in (('og:title', html.escape(title)), ('og:description', text), ('og:image', 'https://tiles.example/t/en/val-gardena.jpg'),
                        ('og:image:alt', 'Val &quot;Gardena&quot;: map of the runs, coloured by their real steepness'), ('og:locale', 'en_US'),
                        ('og:url', 'https://siterkep.hu/t/val-gardena/en/')):  # Facebook reads the page that og:url names
        assert f'<meta property="{name}" content="{value}" />' in page
    assert '<html lang="en">' in page and page_area(page) == [{'box': GARDENA['box']}]
    assert texts(VOGEL, 'en') == ('Vogel: how steep are the runs?', 'Estimated steepness of 11 runs on a map, from terrain heights.')
    assert texts(LIPKA, 'en') == ('Ski area near Lipka: how steep are the runs?', 'Estimated steepness of 1 run on a map, from terrain heights.')
    assert shown_name({**LIPKA, 'near': None}, 'en') == 'Unnamed ski area'
    (tmp_path / 'index.html').write_text(INDEX, encoding='utf-8')
    write_english(tmp_path)
    own = (tmp_path / 'en' / 'index.html').read_text(encoding='utf-8')
    assert 'content="https://siterkep.hu/share-en.jpg"' in own and 'content="https://siterkep.hu/en/"' in own
    assert 'src="./' not in own and 'href="./' not in own
    meta = ''.join(re.findall(r'<meta (?:name="description|property)[^>]*>', own + page))
    assert not re.search('[áéíóöőúüű]', meta)


def test_a_link_counts_the_runs_as_the_app_does():
    # knownRuns in frontend/src/resort/resorts.ts: one of the four is missing, one is recorded under the name beside it
    area = {**GARDENA, 'marked': 4, 'missing': [{'name': '3', 'signed': 1, 'c': [11.7, 46.5]}], 'beside': [0]}
    assert known_runs(area) == 3
    assert texts(area)[1].startswith('3 pálya ') and todo([area], {})[0]['runs'] == 3
    assert known_runs({**GARDENA, 'marked': 21}) == 2  # a lift pass: what is missing is not said
    assert made_from(area) != made_from({**area, 'marked': 5})  # the number is on the picture


def page_area(page):
    return [json.loads(html.unescape(x)) for x in re.findall(r'<meta name="skimap:area" content="([^"]*)" />', page)]


def test_a_page_says_where_its_area_is():
    # frontend/src/resort/pageArea.ts reads it: the map starts there, without waiting for the list of areas
    assert page_area(area_page(INDEX, GARDENA, None)) == [{'box': [11.7, 46.5, 11.8, 46.6]}]
    assert page_area(INDEX) == []


def test_a_page_of_estimates_holds_its_row_of_the_list():
    # so that its card opens without the whole list, which is 370 KB
    row = {**VOGEL, 'name': 'Vogel "Žičnice"', 'towns': [[0.5, 'Ukanc']], 'country': 'SI', 'elev': 1152, 'status': 'e1e6'}
    assert page_area(area_page(INDEX, row, None)) == [{k: v for k, v in row.items() if k not in ('towns', 'runs')}]
    assert page_area(area_page(INDEX, LIPKA, None))[0]['near'] == 'Lipka'


def test_without_a_picture_the_general_one_stays():
    assert '<meta property="og:image" content="https://siterkep.hu/share.jpg" />' in area_page(INDEX, GARDENA, None)


def test_a_changed_index_does_not_pass_unnoticed():
    with pytest.raises(ValueError, match='og:title'):
        area_page(INDEX.replace('og:title', 'og:other'), GARDENA, None)


def test_every_area_has_its_pages_and_a_place_in_the_list(tmp_path):
    (tmp_path / 'index.html').write_text(INDEX, encoding='utf-8')
    bad = {**GARDENA, 'slug': '../x'}
    assert write_pages(tmp_path, [GARDENA, SAALBACH, bad], {'saalbach': 'x', 'en/saalbach': 'x'}, 'https://tiles.example/') == 2
    assert sorted(p.name for p in (tmp_path / 't').iterdir()) == ['saalbach', 'skicircus-saalbach', 'val-gardena']
    both = [(tmp_path / 't' / a / 'index.html').read_text(encoding='utf-8') for a in ('saalbach', 'skicircus-saalbach')]
    assert both[0] == both[1] and 'content="https://tiles.example/t/saalbach.jpg"' in both[0]
    in_english = [(tmp_path / 't' / a / 'en' / 'index.html').read_text(encoding='utf-8') for a in ('saalbach', 'skicircus-saalbach', 'val-gardena')]
    assert in_english[0] == in_english[1] and 'content="https://tiles.example/t/en/saalbach.jpg"' in in_english[0]
    assert 'content="https://siterkep.hu/share-en.jpg"' in in_english[2]  # its picture is not made yet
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


VOGEL = {'id': 'v', 'slug': 'vogel', 'name': 'Vogel', 'runs': 11, 'card': 'eeee', 'lon': 13.8, 'lat': 46.2}
LIPKA = {'id': 'l', 'slug': 'terep-lipka', 'name': None, 'near': 'Lipka', 'unnamed': True, 'runs': 1, 'card': 'ffff', 'lon': 17.0, 'lat': 53.0}


def test_a_place_nobody_recorded_has_a_page_that_says_estimated(tmp_path):
    assert texts(VOGEL) == ('Vogel: milyen meredekek a pályák?', '11 pálya becsült meredeksége térképen, a terep magassági adataiból.')
    assert shown_name(LIPKA) == 'Síterep Lipka közelében' and shown_name({**LIPKA, 'near': None}) == 'Névtelen síterep'
    assert 'a becsült meredekségük szerint' in area_page(INDEX, VOGEL, 'https://tiles.example/t/vogel.jpg')
    (tmp_path / 'index.html').write_text(INDEX, encoding='utf-8')
    assert write_pages(tmp_path, [GARDENA, VOGEL, LIPKA], {}, 'https://tiles.example/') == 3
    assert '<title>Síterep Lipka közelében: ' in (tmp_path / 't' / 'terep-lipka' / 'index.html').read_text(encoding='utf-8')
    sitemap = (tmp_path / 'sitemap.xml').read_text()
    assert '/t/vogel/' in sitemap and 'lipka' not in sitemap  # a made-up name is nothing to search for


def test_the_places_are_the_areas_with_a_card_that_nobody_recorded():
    rows = [VOGEL, LIPKA, {'id': 'x', 'slug': 'x', 'name': 'No heights'}, {**VOGEL, 'id': 'a'}]
    files = {'latest.json': {'areas': 'v/1/areas.json'}, 'v/1/areas.json': {'areas': rows}}

    def fetch(url):
        return json.dumps(files[url.removeprefix('https://tiles.example/')]).encode()

    assert live_places('https://tiles.example', [GARDENA], fetch) == [VOGEL, LIPKA]
    del files['latest.json']['areas']
    assert live_places('https://tiles.example', [GARDENA], fetch) == []


def test_a_places_picture_follows_its_card_and_its_name():
    row, = todo([VOGEL], {}, 'https://tiles.example/')
    assert row == {'address': 'vogel', 'runs': 11, 'name': 'Vogel', 'name_en': 'Vogel', 'card': 'https://tiles.example/cards/eu/eeee.json', 'from': made_from(VOGEL)}
    assert todo([{**VOGEL, 'lon': 13.9}], {'vogel': row['from']}) == []
    assert made_from({**VOGEL, 'card': 'abcd'}) != row['from'] != made_from({**VOGEL, 'name': 'Vogel Ski'})


def test_many_pictures_are_shared_between_jobs():
    assert (jobs(0), jobs(1), jobs(301), len(jobs(3000)), len(jobs(9000))) == ([], ['0/1'], ['0/2', '1/2'], 10, 10)
    rows = [{'address': f'area-{i}'} for i in range(3000)]
    parts = [share(rows, *map(int, j.split('/'))) for j in jobs(3000)]
    assert sum(parts, []) != rows and sorted(r['address'] for p in parts for r in p) == sorted(r['address'] for r in rows)
    assert max(map(len, parts)) < 400


def test_the_list_names_only_pictures_that_were_made(tmp_path):
    made, bucket = tmp_path / 'made', tmp_path / 'bucket'
    made.mkdir()
    client = LocalClient(bucket)
    rows = todo([GARDENA, SAALBACH], {})
    (made / 'en').mkdir()
    for f in ('saalbach.jpg', 'en/saalbach.jpg', 'val-gardena.jpg'):
        (made / f).write_bytes(b'jpg')
    assert upload(client, 'b', rows, made, '7-0-2') == 1  # of the other the English one is missing
    assert (bucket / 't' / 'en' / 'saalbach.jpg').is_file() and not (bucket / 't' / 'val-gardena.jpg').exists()
    assert (bucket / 't' / 'saalbach.jpg').read_bytes() == b'jpg'
    (made / 'en' / 'val-gardena.jpg').write_bytes(b'jpg')
    assert upload(client, 'b', rows[:1], made, '7-1-2') == 1
    assert put_into_list(client, 'b') == 2
    assert json.loads((bucket / 't' / 'pictures.json').read_text()) == {k: r['from'] for r in rows for k in (r['address'], f'en/{r["address"]}')}
    assert put_into_list(client, 'b') == 0  # each job's own list is gone
    assert len(json.loads((bucket / 't' / 'pictures.json').read_text())) == 4

import json

import pytest

from tools.hut_info import Info, info_of, join, load_info, save_info
from tools.huts import Hut, load_huts, write_huts

HUT = Hut(47.2, 12.7, 'r', 'Krefelder Hütte')
TAGS = {'opening_hours': 'Dec-Apr 09:00-16:30'}


@pytest.mark.parametrize('tags,info', [
    ({'website': 'www.huette.at ', 'phone': '+43 6547 7780;+43 1 2'}, Info('', 'https://www.huette.at', '+43 6547 7780')),
    ({'contact:website': 'http://a.at/x', 'opening_hours': 'Mo-Su  09:00-17:00'}, Info('Mo-Su 09:00-17:00', 'http://a.at/x', '')),
    ({'website': 'javascript:alert(1)'}, None), ({'website': 'https://a.at/"><b>'}, None), ({'website': 'me@a.at'}, None),
    ({'phone': '+386 (0) 57 101 447'}, Info('', '', '+386 57 101 447')),
    ({'phone': 'ask at the bar'}, None), ({'opening_hours': 'x' * 200}, None), ({'opening_hours': ' '}, None), ({}, None)])
def test_takes_only_what_can_be_shown(tags, info):
    assert info_of(tags) == info


def test_a_hut_gets_the_tags_of_the_nearest_place_of_its_name():
    far, near = (47.2009, 12.7, 'KREFELDER HÜTTE', {'phone': '+43 111111'}), (47.2002, 12.7, 'Krefelder Hütte', TAGS)
    assert join([HUT], [far, near]) == {HUT: Info('Dec-Apr 09:00-16:30', '', '')}
    assert join([HUT], [(47.2002, 12.7, 'Another', TAGS), (47.21, 12.7, 'Krefelder Hütte', TAGS)]) == {}


def test_places_without_a_name_have_to_be_at_the_same_spot():
    bar, wc = Hut(47.2, 12.7, 'b', ''), Hut(47.2, 12.7, 't', '')
    assert list(join([bar, wc], [(47.2001, 12.7, '', TAGS)])) == [bar]
    assert join([bar], [(47.2005, 12.7, '', TAGS)]) == {}


def test_the_file_and_what_the_app_gets(tmp_path):
    save_info({HUT: Info('Dec-Apr', '', '+43 1'), Hut(46.5, 11.0, 'b', ''): Info('', 'https://b.at', '')}, tmp_path / 'i.gz')
    out = write_huts(tmp_path / 'huts.json', [HUT, Hut(46.5, 11.0, 'b', ''), Hut(46.5, 11.0, 't', '')], load_info(tmp_path / 'i.gz'))
    assert json.loads(out.read_text(encoding='utf-8'))['huts'] == [
        [46.5, 11.0, 'b', '', {'w': 'https://b.at'}], [46.5, 11.0, 't'], [47.2, 12.7, 'r', 'Krefelder Hütte', {'h': 'Dec-Apr', 'p': '+43 1'}]]


def test_the_list_in_the_repository():
    info, huts = load_info(), {h[:3] for h in load_huts()}
    assert len(info) > 1000 and sum(k in huts for k in info) > 0.9 * len(info)
    assert all(info_of({'opening_hours': i.hours, 'website': i.web, 'phone': i.phone}) == i for i in info.values())

import pytest

from tools.unnamed import fill_names, lift_name


@pytest.mark.parametrize('names, want', [
    (['Skilift Halblech'], 'Skilift Halblech'),
    (['Hinterreitlift I', 'Hinterreitlift II'], 'Hinterreitlift'),
    (['Skilift Schnaittach 1', 'Skilift Schnaittach 2', None], 'Skilift Schnaittach'),
    (['Kornberglift', 'Zauberteppich'], 'Kornberglift'),            # the magic carpet beside it says nothing
    (['Бугель "Затишок" (не працює)'], 'Бугель "Затишок"'),
    (['Ski lift Puhovac, Ски лифт Пуховац'], 'Ski lift Puhovac'),
    (['Crêt', 'Sous le Bourbouiller'], None),                       # which of the two would it be?
    (['Skilift'], None), (['Lift 1'], None), (['Tatrapoma H 130'], None), (['Бугель'], None), (['Kinderlift'], None),
    (['felvonó'], None), (['Großer Lift', 'Kleiner Lift'], None), ([None, ''], None), ([], None),
])
def test_a_lift_names_its_area_only_when_its_name_says_something(names, want):
    assert lift_name(names) == want


def test_an_area_without_a_name_is_called_after_its_lift_or_the_nearest_town():
    areas = [{'id': 'a', 'name': None, 'towns': [[1.2, 'Halblech']]},
             {'id': 'b', 'name': ' ', 'towns': [[0.4, 'Власина', 'Vlasina'], [2.0, 'Else']]},
             {'id': 'c', 'name': None}, {'id': 'd', 'name': 'Hochkar', 'towns': [[3, 'Göstling']]}]
    assert fill_names(areas, [{'name': 'Skilift Halblech', 'areas': ['a', 'd']}, {'name': 'Skilift', 'areas': ['b']}]) == 2
    assert [(a['name'], a.get('near'), a.get('unnamed')) for a in areas] == [
        ('Skilift Halblech', None, True), (None, 'Vlasina', True), (None, None, True), ('Hochkar', None, None)]

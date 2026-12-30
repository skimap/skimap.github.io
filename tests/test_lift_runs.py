"""Circuits such as the Sellaronda hold the lifts they ride, and OpenSkiMap gives those as downhill runs."""
import pytest

from tools.lift_runs import LiftPoints, links_back

LIFT = [[11.7535, 46.5533, 1565.0], [11.7541, 46.5461, 1830.4], [11.7549, 46.5386, 2249.1]]
CIRCUIT, WAY = {'type': 'openstreetmap', 'id': 'relation/1819422'}, {'type': 'openstreetmap', 'id': 'way/7'}


def lift(coords, kind='LineString'):
    return {'type': 'Feature', 'properties': {'id': 'l', 'status': 'operating'},
            'geometry': {'type': kind, 'coordinates': coords}}


def run(coords, *sources):
    return {'type': 'Feature', 'properties': {'id': 'r', 'uses': ['downhill'], 'sources': list(sources)},
            'geometry': {'type': 'LineString', 'coordinates': coords}}


def test_a_lift_that_only_a_circuit_calls_a_run_is_a_ride():
    lifts = LiftPoints([lift(LIFT)])
    assert lifts.ride(run(LIFT, CIRCUIT))
    assert lifts.ride(run(LIFT[1:], CIRCUIT, {'type': 'openstreetmap', 'id': 'relation/1819421'}))  # a part, two circuits


def test_two_lifts_in_a_row_are_one_ride():
    top = [LIFT[-1], [11.7560, 46.5330, 2480.0]]
    assert LiftPoints([lift(LIFT), lift(top)]).ride(run(LIFT + top[1:], CIRCUIT))
    assert LiftPoints([lift([LIFT, top], 'MultiLineString')]).ride(run(LIFT + top[1:], CIRCUIT))


@pytest.mark.parametrize('coords, sources', [
    (LIFT, [WAY]),                                      # drawn as a slope of its own: a lift line that is skied
    (LIFT, [WAY, CIRCUIT]),                             # the same as part of a circuit
    ([*LIFT[:2], [11.7600, 46.5400, 2100.0]], [CIRCUIT]),  # a slope of a circuit that starts at a lift
    (LIFT, []),                                         # nothing said about where it is from
])
def test_a_slope_stays_a_slope(coords, sources):
    assert not LiftPoints([lift(LIFT)]).ride(run(coords, *sources))


def test_without_lifts_nothing_is_a_ride():
    assert not LiftPoints([]).ride(run(LIFT, CIRCUIT))
    assert not LiftPoints([{'geometry': None}]).ride({'geometry': None, 'properties': None})


@pytest.mark.parametrize('props, top, back', [
    ({'oneway': False}, 1668.8, True),   # the Arabba Fly: 32 m up over 447 m
    ({'oneway': False}, 1604.0, True),   # drawn from its higher end
    ({'oneway': False}, 1690.0, False),  # a slope's lift that walkers may take down
    ({'oneway': None}, 1668.8, False),   # nothing said
    ({'oneway': False, 'liftType': 'drag_lift'}, 1668.8, False),
])
def test_a_nearly_level_chairlift_marked_both_ways_takes_skiers_back(props, top, back):
    f = lift([[11.8719757, 46.4943425, 1636.5], [11.8691679, 46.4978625, top]])
    f['properties'].update({'liftType': 'chair_lift', **props})
    assert links_back(f) is back


def test_a_lift_without_heights_is_not_said_to_take_anyone_back():
    f = lift([[11.8719757, 46.4943425], [11.8691679, 46.4978625, None]])
    f['properties'].update(liftType='chair_lift', oneway=False)
    assert not links_back(f)
    assert not links_back({'geometry': None, 'properties': None})

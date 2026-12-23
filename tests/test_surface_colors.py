from pathlib import Path

import numpy as np

from tools.surface.colors import RISE_RGB, SHADES, grade_of_difficulty, grade_of_steepness, shade_index

REPO = Path(__file__).resolve().parent.parent


def test_colors_match_the_site():
    legend = (REPO / 'frontend/src/legend.ts').read_text()
    assert all(h in legend for h in SHADES) and len(SHADES) == 8
    assert 'PISTE_LIMITS = [10, 18, 25, 30, 35, 40, 50]' in legend
    assert list(shade_index(np.array([0.05, 0.10, 0.27, 0.6]))) == [0, 1, 3, 7]
    assert [grade_of_steepness(v) for v in (0.25, 0.2501, 0.40, 0.41)] == [0, 1, 1, 2]
    assert [grade_of_difficulty(d) for d in ('novice', 'easy', 'intermediate', 'expert', 'freeride', None)] == [0, 0, 1, 2, None, None]


def test_rise_colour_matches_the_site():
    hex_ = '#%02x%02x%02x' % RISE_RGB
    assert hex_ in (REPO / 'frontend/src/legend.ts').read_text()
    assert hex_ in (REPO / 'ski_renderer/src/main.rs').read_text().replace('0x', '#') and hex_ not in SHADES

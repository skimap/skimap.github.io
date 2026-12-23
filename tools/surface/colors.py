"""Steepness colours shared with the site (frontend/src/legend.ts)."""
import numpy as np

LIMITS = (0.10, 0.18, 0.25, 0.30, 0.35, 0.40, 0.50)
SHADES = ('#74b9f0', '#2f86e0', '#0d4fb0', '#ef6f6c', '#d7262b', '#8e0f14', '#4b4b4b', '#000000')

RISE_RGB = (0x9a, 0xa8, 0xbd)  # uphill: neutral grey-blue, RISE_COLOR in legend.ts
FLAT_RGB = (0xee, 0xf3, 0xf9)  # flat areas: pale snow, FLAT_COLOR in legend.ts
RISE_BELOW = -0.02  # steepness under this (a climb of more than 2 %) is uphill

GRADE_TOPS = (LIMITS[2], LIMITS[5])  # upper limit of blue (25%) and red (40%); black has none
STEEPER_MARGIN = 0.02  # an average must clear a signed grade's limit by more than this to be "steeper"

_DIFFICULTY = {'novice': 0, 'easy': 0, 'intermediate': 1, 'advanced': 2, 'expert': 2}


def shade_index(steep):
    """Class 0..7 of a steepness (rise/run); a limit belongs to the class above it."""
    return np.searchsorted(np.asarray(LIMITS), np.asarray(steep, dtype=float), side='right')


def grade_of_steepness(steepest: float) -> int:
    """0 blue (<= 25%), 1 red (<= 40%), 2 black."""
    return 0 if steepest <= 0.25 else 1 if steepest <= 0.40 else 2


def grade_of_difficulty(d):
    return _DIFFICULTY.get(d) if d else None

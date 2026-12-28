"""The music of the third cut: one tune of our own, played by a few recorded instruments. Calm on purpose: no drum rolls, no crashes.

  python3 video/lejto/score.py SAMPLES OUT.wav [PLAN.json]      (needs numpy and ffmpeg)
  python3 video/lejto/score.py --plan      prints the long film's plan; cut.mjs makes one for a shorter film from it

SAMPLES is a checkout of VSCO 2 Community Edition (github.com/sgossner/VSCO-2-CE, CC0; prepare.mjs fetches it).
A bar lasts 2.7 s (four beats, 88.9 a minute) and the first full one begins at 0.45 s: the scenes change on the bars.
"""
import glob
import json
import os
import re
import subprocess
import sys
import wave
from functools import lru_cache

import numpy as np

R, LENGTH = 48000, 167.4
BEAT, FIRST = 0.675, 0.45
rng = np.random.default_rng(5)
NOTE = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
midi = lambda n: NOTE[n[:-1]] + 12 * (int(n[-1]) + 1)
at = lambda bar, beat=0.0: FIRST + BEAT * (4 * bar + beat)  # of the film
times = lambda sec: np.arange(int(sec * R)) / R

# ---- which bar of the tune stands where. Everything below up to TAPS counts in the tune's own bars, as they were written;
# TAPS, WAIT and the notes of the filling slopes count in the bars of the film.
ORDER = [0, 1, 2, 3, 4, 6, 7, 8, 9, 5, 10, 14, 11,  # what it is, and where it comes from
         39, 40, 41, 42, 43,  # what is missing
         12, 13, 14, 15, 56, 57, 28, 49, 54, 55, 31, 32, 33, 34,  # the evening before
         16, 17, 18, 19, 20, 29, 30, 21, 22, 23, 24, 25, 26, 35, 36, 37, 38, 39,  # the day
         44, 45, 46, 47, 48, 50, 51, 52, 58, 59, 60, 61]  # the last evening, the next day, the name
WAIT = {28: (5, 8), 34: (5, 8), 54: (6, 8)}  # film bar: eighths in which the marimba is silent, for the signal and for a tap
# ---- the tune: (bar, beat, beats long, note)
TUNE = [(2, 0, 1.5, "B4"), (2, 1.5, .5, "D5"), (2, 2, 1, "G5"), (2, 3, 1, "F#5"), (3, 0, 2, "E5"), (3, 2, 1, "C#5"), (3, 3, 1, "E5"),
        (5, 0, 1.5, "F#5"), (5, 1.5, .5, "E5"), (5, 2, 1, "D5"), (5, 3, 1, "A4"), (6, 0, 1, "B4"), (6, 1, 1, "D5"), (6, 2, 1, "E5"), (6, 3, 1, "A5"),
        (9, 0, 1.5, "B4"), (9, 1.5, .5, "D5"), (9, 2, 1, "G5"), (9, 3, 1, "F#5"), (10, 0, 1, "E5"), (10, 1, 1, "G5"), (10, 2, 2, "A5"),
        (11, 0, 1.5, "A5"), (11, 1.5, .5, "F#5"), (11, 2, 1, "E5"), (11, 3, 1, "D5"), (16, 0, 1.5, "F#5"), (16, 1.5, .5, "D5"), (16, 2, 1, "B4"), (16, 3, 1, "D5"),
        (18, 0, 2.5, "E5"), (19, 0, 1.5, "F#5"), (19, 1.5, .5, "E5"), (19, 2, 1, "D5"), (19, 3, 1, "A5"), (20, 0, 1, "G5"), (20, 1, 1, "E5"), (20, 2, 1.8, "D5"),
        # the sun: a slow rise
        (21, 0, 2, "B4"), (21, 2, 2, "E5"), (22, 0, 1.5, "G5"), (22, 1.5, .5, "F#5"), (22, 2, 2, "E5"), (24, 0, 1.5, "A5"), (24, 1.5, .5, "B5"), (24, 2, 1, "A5"), (24, 3, 1, "F#5"),
        (25, 0, 1.5, "G5"), (25, 1.5, .5, "E5"), (25, 2, 1, "C5"), (25, 3, 1, "E5"), (26, 0, 2, "D5"), (26, 2, 1, "G5"), (26, 3, 1, "B5"),
        (27, 0, 1.5, "E5"), (27, 1.5, .5, "G5"), (27, 2, 2, "C6"), (28, 0, 1.5, "B5"), (28, 1.5, .5, "A5"), (28, 2, 1, "G5"), (28, 3, 1, "E5"),
        # on the way; it breaks off with the signal, and the first tune answers, alone
        (29, 0, 1, "A5"), (29, 1, .5, "F#5"), (29, 1.5, .5, "E5"), (29, 2, 1, "C#5"), (29, 3, 1, "E5"), (30, 0, 1.5, "F#5"), (30, 1.5, .5, "A5"), (30, 2, 1, "D6"), (30, 3, 1, "A5"), (31, 0, 1, "B5"),
        (32, 0, 1.5, "B4"), (32, 1.5, .5, "D5"), (32, 2, 1, "G5"), (32, 3, 1, "F#5"), (33, 0, 2, "E5"), (33, 2, 1, "C#5"), (33, 3, 1, "E5"), (34, 0, 1.5, "F#5"), (34, 1.5, .5, "G5"), (34, 2, 2, "A5"),
        # friends
        (35, 0, 1, "F#5"), (35, 1, 1, "D5"), (35, 2, 1, "B5"), (35, 3, 1, "A5"), (36, 0, 1.5, "G5"), (36, 1.5, .5, "A5"), (36, 2, 2, "B5"), (37, 0, 1, "E5"), (37, 1, 1, "F#5"), (37, 2, 1, "G5"), (37, 3, 1, "E5"),
        (38, 0, 2, "A5"), (38, 2, 1, "F#5"), (38, 3, 1, "D5"), (39, 0, 1.5, "D5"), (39, 1.5, 2.5, "B4"),
        # what is missing: two bars, one note, and up again
        (40, 0, 2, "G4"), (40, 2, 2, "B4"), (41, 0, 1, "E5"), (41, 1, 1, "D5"), (41, 2, 2, "B4"), (42, 0, 4, "E4"), (43, 0, 1, "A4"), (43, 1, 1, "B4"), (43, 2, 1, "C#5"), (43, 3, 1, "E5"),
        # add your day: the first tune, whole
        (44, 0, 1.5, "F#5"), (44, 1.5, .5, "E5"), (44, 2, 1, "D5"), (44, 3, 1, "A4"), (45, 0, 1.5, "B4"), (45, 1.5, .5, "D5"), (45, 2, 1, "G5"), (45, 3, 1, "F#5"), (46, 0, 2, "E5"), (46, 2, 1, "C#5"), (46, 3, 1, "E5"),
        (48, 0, 1, "D5"), (48, 1, 1, "F#5"), (48, 2, 1, "B5"), (48, 3, 1, "A5"), (49, 0, 1, "G5"), (49, 2, 2, "A5"), (50, 0, 1, "G5"), (50, 1, 1, "F#5"), (50, 2, 1, "E5"), (50, 3, 1, "C#5"),
        # home
        (51, 0, 1.5, "F#5"), (51, 1.5, .5, "A5"), (51, 2, 2, "D6"), (52, 0, 1, "B5"), (52, 1, 1, "A5"), (52, 2, 1, "G5"), (52, 3, 1, "F#5"), (53, 0, 1.5, "E5"), (53, 1.5, .5, "F#5"), (53, 2, 1, "G5"), (53, 3, 1, "E5"),
        # on the home screen: the harp says it alone, the others come back for the end
        (54, 0, 1.5, "B4"), (54, 1.5, .5, "D5"), (54, 2, 2, "G5"), (55, 0, 1.5, "A4"), (55, 1.5, .5, "C#5"), (55, 2, 2, "E5"), (56, 0, 1, "F#5"), (56, 1, 1, "A5"), (56, 2, 2, "D5"), (57, 0, 1.5, "D5"), (57, 1.5, .5, "F#5"), (57, 2, 2, "B5"),
        (58, 0, 1.5, "G5"), (58, 1.5, .5, "F#5"), (58, 2, 1, "E5"), (58, 3, 1, "A5"), (59, 0, 2, "F#5"), (59, 2, 2, "E5"), (61, 0, 3.2, "D5"),
        # the bars added for more time to read, and for the search by town (12 to 15)
        (4, 0, 2, "D5"), (4, 2, 1, "C#5"), (4, 3, 1, "E5"), (8, 0, 1.5, "G5"), (8, 1.5, 0.5, "F#5"), (8, 2, 2, "E5"), (12, 0, 1.5, "B5"), (12, 1.5, 0.5, "A5"), (12, 2, 2, "G5"), (13, 0, 1.5, "C#5"), (13, 1.5, 0.5, "E5"), (13, 2, 2, "A5"), (14, 0, 1, "F#5"), (14, 1, 1, "A5"), (14, 2, 2, "C#6"),
        (15, 0, 1, "B5"), (15, 1, 1, "A5"), (15, 2, 1, "G5"), (15, 3, 1, "E5"), (17, 0, 2, "E5"), (17, 2, 1, "G5"), (17, 3, 1, "F#5"), (23, 0, 1.5, "C5"), (23, 1.5, 0.5, "E5"), (23, 2, 2, "G5"), (47, 0, 1.5, "F#5"), (47, 1.5, 0.5, "E5"), (47, 2, 1, "D5"), (47, 3, 1, "A4"), (60, 0, 2, "B4"), (60, 2, 2, "C#5")]
# ---- the harmony: (bar, beat, beats long, bass, chord)
HARMONY = sorted([(0, 0, 4, "D3", "A3 D4 F#4"), (1, 0, 4, "B2", "B3 D4 F#4"), (2, 0, 4, "G2", "B3 D4 G4"), (3, 0, 4, "A2", "A3 C#4 E4"), (5, 0, 4, "D3", "A3 D4 F#4"),
           (6, 0, 2, "G2", "B3 D4 G4"), (6, 2, 2, "A2", "C#4 E4 A4"), (7, 0, 4, "B2", "B3 D4 F#4"), (9, 0, 4, "G2", "B3 D4 G4"), (10, 0, 2, "E2", "B3 E4 G4"), (10, 2, 2, "A2", "C#4 E4 A4"),
           (11, 0, 4, "D3", "A3 D4 F#4"), (16, 0, 2, "B2", "B3 D4 F#4"), (16, 2, 2, "G2", "B3 D4 G4"), (18, 0, 1.5, "A2", "A3 D4 E4"), (18, 1.5, 1, "A2", "A3 C#4 E4"),
           (19, 0, 4, "D3", "A3 D4 F#4"), (20, 0, 2, "G2", "B3 D4 G4"), (20, 2, 2, "D3", "A3 D4 F#4"),
           (21, 0, 4, "E2", "B3 E4 G4"), (22, 0, 4, "C3", "C4 E4 G4"), (24, 0, 4, "D3", "A3 D4 F#4"), (25, 0, 4, "C3", "C4 E4 G4"), (26, 0, 4, "G2", "B3 D4 G4"), (27, 0, 4, "C3", "C4 E4 G4"), (28, 0, 4, "E2", "B3 E4 G4"),
           (29, 0, 4, "A2", "A3 C#4 E4"), (30, 0, 4, "D3", "A3 D4 F#4"), (31, 0, 4, "B2", "B3 D4 F#4"), (32, 0, 4, "G2", "B3 D4 G4"), (33, 0, 4, "A2", "A3 C#4 E4"), (34, 0, 4, "D3", "A3 D4 F#4"),
           (35, 0, 4, "B2", "B3 D4 F#4"), (36, 0, 4, "G2", "B3 D4 G4"), (37, 0, 2, "E2", "B3 E4 G4"), (37, 2, 2, "A2", "C#4 E4 A4"), (38, 0, 4, "D3", "A3 D4 F#4"), (39, 0, 4, "G2", "B3 D4 G4"),
           (40, 0, 4, "E2", "B3 E4 G4"), (41, 0, 2, "C3", "C4 E4 G4"), (41, 2, 2, "B2", "B3 D4 F#4"), (42, 0, 4, "E2", "B3 E4 G4"), (43, 0, 4, "A2", "A3 C#4 E4"),
           (44, 0, 4, "D3", "A3 D4 F#4"), (45, 0, 4, "G2", "B3 D4 G4"), (46, 0, 4, "A2", "A3 C#4 E4"), (48, 0, 4, "B2", "B3 D4 F#4"), (49, 0, 1, "E2", "B3 E4 G4"), (49, 1, 3, "A2", "C#4 E4 A4"), (50, 0, 2, "G2", "B3 D4 G4"), (50, 2, 2, "A2", "C#4 E4 A4"),
           (51, 0, 4, "D3", "A3 D4 F#4"), (52, 0, 2, "G2", "B3 D4 G4"), (52, 2, 2, "B2", "B3 D4 F#4"), (53, 0, 2, "E2", "B3 E4 G4"), (53, 2, 2, "A2", "C#4 E4 A4"), (54, 0, 4, "G2", "B3 D4 G4"), (55, 0, 4, "A2", "A3 C#4 E4"),
           (56, 0, 4, "D3", "A3 D4 F#4"), (57, 0, 4, "B2", "B3 D4 F#4"), (58, 0, 2, "G2", "B3 D4 G4"), (58, 2, 2, "A2", "C#4 E4 A4"), (59, 0, 2, "D3", "A3 D4 F#4"), (59, 2, 2, "A2", "A3 C#4 E4"), (61, 0, 4, "D3", "A3 D4 F#4"),
        # the bars added for more time to read, and for the search by town (12 to 15)
        (4, 0, 2, "A2", "A3 D4 E4"), (4, 2, 2, "A2", "A3 C#4 E4"), (8, 0, 4, "E2", "B3 E4 G4"), (12, 0, 4, "G2", "B3 D4 G4"), (13, 0, 4, "A2", "A3 C#4 E4"), (14, 0, 4, "F#2", "A3 C#4 F#4"), (15, 0, 2, "G2", "B3 D4 G4"), (15, 2, 2, "A2", "C#4 E4 A4"),
        (17, 0, 4, "E2", "B3 E4 G4"), (23, 0, 4, "A2", "A3 C4 E4"), (47, 0, 4, "D3", "A3 D4 F#4"), (60, 0, 2, "G2", "B3 D4 G4"), (60, 2, 2, "A2", "C#4 E4 A4")])
# how strongly each bar is played, ten in a row
FORCE = [0.42, 0.60, 0.62, 0.58, 0.60, 0.66, 0.72, 0.42, 0.44, 0.44,
         0.66, 0.84, 0.62, 0.50, 0.60, 0.74, 0.50, 0.50, 0.50, 0.78,
         0.58, 0.36, 0.44, 0.60, 0.74, 0.54, 0.64, 0.58, 0.72, 0.66,
         0.74, 0.46, 0.44, 0.60, 0.76, 0.60, 0.62, 0.64, 0.66, 0.40,
         0.46, 0.54, 0.30, 0.60, 0.66, 0.70, 0.62, 0.68, 0.70, 0.60,
         0.68, 0.86, 0.78, 0.60, 0.46, 0.50, 0.58, 0.64, 0.78, 0.68,
         0.60, 0.56]
PUSH = (1, 2, 3, 4, 5, 6, 10, 11, 12, 14, 15, 19, 23, 24, 25, 26, 28, 29, 30, 33, 34, 36, 37, 38, 43, 44, 45, 46, 47, 48, 50, 51, 52, 56, 57, 58, 60)  # bars in which low strings move on in eighths


ALONE = (8, 9, 13, 16, 17, 18, 31, 32, 39, 40, 42, 54, 55)  # the harp has the tune alone
DEEP = (6, 10, 11, 12, 15, 19, 20, 24, 26, 28, 30, 34, 38, 44, 45, 47, 48, 51, 52, 53, 56, 58, 59, 61)  # the double bass joins
THIN = (8, 9, 13, 16, 21, 32, 39, 40, 54, 61)  # the marimba plays every other note
TAPS = [(6, 0), (19, 0), (21, 0), (22, 2.2), (24, 2), (29, 1.2), (29, 2), (30, 0), (34, 3), (37, 3), (43, 3), (46, 1), (46, 3), (47, 3.6), (54, 3)]
SEVENTEEN, FILLED = 15, 56  # the bars in which the recorded slopes fill, and the missing one


def chord_at(bar, beat):
    return [h for h in HARMONY if (h[0], h[1]) <= (bar, beat + 0.01)][-1]


# ---- the players: folder, octaves between the file's name and the true note, the soft and the full recordings
PLAYERS = {"violins": ("Strings/Violin Section/susVib", 12, "v1", "v2"), "violas": ("Strings/Viola Section/susvib", 12, "v1", "v2"), "cellos": ("Strings/Cello Section/susvib", 12, "v1", "v3"),
           "basses": ("Strings/Solo Contrabass/SusVib", 12, "v1", "v3"), "cello strokes": ("Strings/Cello Section/spic", 12, "v1", "v2"),
           "harp": ("Strings/Harp", 0, "", ""), "marimba": ("Percussion/Marimba", 12, "", "")}


@lru_cache(None)
def read(f):
    b = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-f", "f32le", "-ac", "2", "-ar", str(R), "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(b, "<f4").reshape(-1, 2).astype(float)
    loud = np.abs(x).max(1)
    x = x[max(0, int(np.argmax(loud > 0.12 * loud.max())) - 240):]
    w = min(len(x), R // 2)
    return x / np.sqrt((x[:w] ** 2).mean())  # as loud as the others in its first half second


@lru_cache(None)
def files(player, full):
    folder, up, soft, loud = PLAYERS[player]
    out = {}
    for f in sorted(glob.glob(glob.escape(os.path.join(SAMPLES, folder)) + "/*.wav")):
        m = re.search(r"_([A-G]#?)(\d)_", f)
        if m and f"{loud if full else soft}" in f:
            n = midi(m[1] + m[2]) + up
            if 24 <= n <= 96:
                out.setdefault(n, []).append(f)
    return out


def play(player, note, sec, full=True, attack=0.004, release=0.12):
    n, have = midi(note), files(player, full)
    near = min(have, key=lambda k: (abs(k - n), k))
    x = read(have[near][int(rng.integers(len(have[near])))])
    step = 2 ** ((n - near) / 12)
    i = np.arange(min(int(sec * R), int((len(x) - 2) / step))) * step
    j = i.astype(int)
    y = x[j] + (x[j + 1] - x[j]) * (i - j)[:, None]
    t = np.arange(len(y)) / R
    return y * (np.minimum(1, t / attack) * np.clip((len(y) / R - t) / release, 0, 1))[:, None]


def hit(path, sec=4.0):
    x = read(os.path.join(SAMPLES, path))[:int(sec * R)]
    return x * np.clip((len(x) - np.arange(len(x))) / (0.3 * R), 0, 1)[:, None]


def air(sec, low, high):
    n = int(sec * R)
    f, k = np.fft.rfft(rng.standard_normal(n)), np.fft.rfftfreq(n, 1 / R)
    x = np.fft.irfft(f * np.exp(-(np.log(np.maximum(k, 1) / np.sqrt(low * high)) / np.log(high / low)) ** 2 * 3), n)
    return x / np.abs(x).max()


class Mix:
    def __init__(self):
        self.dry, self.send = np.zeros((int((LENGTH + 6) * R), 2)), np.zeros((int((LENGTH + 6) * R), 2))

    def add(self, x, when, gain, pan=0.0, room=0.3):
        i, x = int(when * R), x[max(0, -int(when * R)):]
        i, n = max(0, i), min(len(x), len(self.dry) - max(0, i))
        y = gain * x[:n] * [np.sqrt(1 - pan), np.sqrt(1 + pan)]
        self.dry[i:i + n] += y
        self.send[i:i + n] += room * y

    def out(self):
        t, n = times(2.2), len(self.dry) + int(2.3 * R)
        x = self.dry.copy()
        for c in range(2):
            tail = np.r_[np.zeros(int(0.022 * R)), sum(air(2.2, lo, hi) * np.exp(-d * t) for lo, hi, d in ((150, 700, 2.6), (700, 2500, 3.2), (2500, 7000, 5.5))) * np.minimum(1, t / 0.01)]
            x[:, c] += np.fft.irfft(np.fft.rfft(self.send[:, c], n) * np.fft.rfft(tail / np.sqrt((tail ** 2).sum()), n), n)[:len(x)]
        return x


def compose(m):
    human = lambda: float(rng.uniform(-0.007, 0.007))
    placed = lambda rows: [(film, *row) for film, bar in enumerate(ORDER) for row in rows if row[0] == bar]
    for film, bar, beat, long, bass, chord in placed(HARMONY):  # held chords, soft bows
        f, sec, att = FORCE[bar], long * BEAT + 0.6, 0.22 if bar in PUSH else 0.4
        for k, n in enumerate(chord.split()):
            m.add(play(("violas", "violas", "violins")[k], n, sec, False, att, 0.6), at(film, beat) - 0.10, 0.022 * f, (-0.25, 0.3, -0.4)[k], 0.45)
        if film:
            m.add(play("cellos", bass, sec, False, att, 0.6), at(film, beat) - 0.08, 0.030 * f, 0.2, 0.35)
            low = bass[:-1] + str(int(bass[-1]) - 1)
            if bar in DEEP and midi(low) >= midi("E1"):
                m.add(play("basses", low, sec, False, att, 0.6), at(film, beat) - 0.08, 0.040 * f, 0.1, 0.25)
    for film, bar, beat, long, n in placed(TUNE):  # the tune: the harp has it, the violins join where the map is on the screen
        f = FORCE[bar]
        m.add(play("harp", n, 3.0, release=0.8), at(film, beat), 0.085 * (0.45 + 0.6 * f), 0.12, 0.5)
        if bar not in ALONE:
            m.add(play("violins", n, long * BEAT + 0.22, bar in (11, 19, 24, 28, 34, 51, 52, 58), 0.09, 0.22), at(film, beat) - 0.07, 0.036 * f, -0.3, 0.5)
    for film, bar in enumerate(ORDER):  # the marimba under it: up and down the chord, never the same way in two bars that follow each other
        if bar in (7, 42):  # it waits for a tap; it stops for what is missing
            continue
        way = [(0, 2, 1, 2, 3, 2, 1, 2), (0, 1, 2, 3, 2, 1, 2, 1), (3, 2, 1, 0, 1, 2, 3, 2)][film % 3]
        for k in range(8):
            if k in range(*WAIT.get(film, (0, 0))) or bar in THIN and k % 2:
                continue
            tones = chord_at(bar, k / 2)[4].split()
            n = (tones + [tones[0][:-1] + str(int(tones[0][-1]) + 1)])[way[k]]
            m.add(play("marimba", n, 1.6, release=0.4), at(film, k / 2) + human(), 0.040 * (0.5 + 0.6 * FORCE[bar]) * (1.2 if k % 4 == 0 else 1), (-0.35, 0.35)[k % 2], 0.35)
    for film, bar in enumerate(ORDER):
        for k in range(8 if bar in PUSH else 0):
            bass = chord_at(bar, k / 2)[3]
            m.add(play("cello strokes", bass, 0.5, False, release=0.2), at(film, k / 2) + human(), 0.052 * FORCE[bar] * (1.3 if k % 4 == 0 else 1), 0.2, 0.3)
    drum = os.path.join("VSCO 1 Percussion/drums/bass", "bdrum_mp_1.wav")
    for film, bar, beat, g in placed([(1, 0, 1.0), (2, 0, 0.7), (5, 0, 0.7), (6, 0, 0.6), (6, 2, 0.5), (11, 0, 1.0), (11, 2, 0.5), (12, 0, 0.7), (15, 0, 0.8), (19, 0, 0.9), (19, 2, 0.4), (24, 0, 0.9), (26, 0, 0.6), (28, 0, 0.7),
                         (29, 0, 0.6), (30, 0, 0.8), (34, 0, 0.9), (36, 0, 0.6), (38, 0, 0.6), (43, 0, 0.5), (44, 0, 0.8), (45, 0, 0.6), (47, 0, 0.6), (48, 0, 0.7), (51, 0, 1.0), (51, 2, 0.4), (52, 0, 0.7), (56, 0, 0.6),
                         (58, 0, 0.8), (59, 0, 0.5), (61, 0, 0.7)]):  # a soft, low drum
        m.add(hit(drum, 2.0), at(film, beat), 0.095 * g, 0, 0.35)
    # the picture's own: a finger on the glass; and a low note for each slope that fills
    t = times(0.09)
    tap = np.sin(2 * np.pi * 1150 * t) * np.exp(-75 * t) + 0.5 * air(0.09, 1800, 5000) * np.exp(-160 * t)
    for bar, beat in TAPS:
        m.add(tap[:, None].repeat(2, 1), at(bar, beat), 0.07 if bar < 7 else 0.055, 0, 0.1)
    for i, n in enumerate("E4 G4 A4 B4 D5 E5 G5 A5 B5 A5 G5 E5 D5 B4 D5 E5 G5".split() if SEVENTEEN is not None else []):
        m.add(play("marimba", n, 1.2, release=0.4), at(SEVENTEEN) + 0.8 + 0.055 * i, 0.022, 0.3 * (-1) ** i, 0.4)
    for i, n in enumerate("D4 F#4 A4 D5 F#5 A5 D6".split() if FILLED is not None else []):  # the one that is filled the next day
        m.add(play("marimba", n, 1.4, release=0.5), at(FILLED, 1.4) + 0.26 * i, 0.030, -0.3 + 0.1 * i, 0.45)


def main(out):
    m = Mix()
    compose(m)
    x, n = m.out(), int(LENGTH * R)
    x[:len(x) - n] += x[n:]  # it runs on without a cut: what still rings at the end rings on over the beginning
    x = x[:n]
    x = np.tanh(x / np.abs(x).max() * 0.9)  # only the highest peaks are rounded off
    x *= 0.68 / np.abs(x).max()
    with wave.open(out, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(R)
        w.writeframes((x * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    if sys.argv[1] == "--plan":
        print(json.dumps({"order": ORDER, "wait": WAIT, "taps": TAPS}))
        sys.exit()
    SAMPLES = sys.argv[1]
    if len(sys.argv) > 3:
        with open(sys.argv[3], encoding="utf-8") as f:
            plan = json.load(f)
        LENGTH, ORDER, TAPS, SEVENTEEN, FILLED = (plan[k] for k in ("length", "order", "taps", "seventeen", "filled"))
        WAIT = {int(k): v for k, v in plan["wait"].items()}
    main(sys.argv[2])

"""The music of the third cut: one tune of our own, played by a few recorded instruments. Calm on purpose: no drum rolls, no crashes.

  python3 video/lejto/score.py SAMPLES OUT.wav      (needs numpy and ffmpeg)

SAMPLES is a checkout of VSCO 2 Community Edition (github.com/sgossner/VSCO-2-CE, CC0; prepare.mjs fetches it).
A bar lasts 2.7 s (four beats, 88.9 a minute) and the first full one begins at 0.45 s: the scenes change on the bars.
"""
import glob
import os
import re
import subprocess
import sys
import wave
from functools import lru_cache

import numpy as np

R, LENGTH = 48000, 38.4
BEAT, FIRST = 0.675, 0.45
rng = np.random.default_rng(5)
NOTE = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
midi = lambda n: NOTE[n[:-1]] + 12 * (int(n[-1]) + 1)
at = lambda bar, beat=0.0: FIRST + BEAT * (4 * bar + beat)
times = lambda sec: np.arange(int(sec * R)) / R

# ---- the tune: (bar, beat, beats long, note)
TUNE = [(2, 0, 1.5, "B4"), (2, 1.5, .5, "D5"), (2, 2, 1, "G5"), (2, 3, 1, "F#5"), (3, 0, 2, "E5"), (3, 2, 1, "C#5"), (3, 3, 1, "E5"),
        (4, 0, 1.5, "F#5"), (4, 1.5, .5, "E5"), (4, 2, 1, "D5"), (4, 3, 1, "A4"), (5, 0, 1, "B4"), (5, 1, 1, "D5"), (5, 2, 1, "E5"), (5, 3, 1, "A5"),
        (7, 0, 1.5, "B4"), (7, 1.5, .5, "D5"), (7, 2, 1, "G5"), (7, 3, 1, "F#5"), (8, 0, 1, "E5"), (8, 1, 1, "G5"), (8, 2, 2, "A5"),
        (9, 0, 1.5, "A5"), (9, 1.5, .5, "F#5"), (9, 2, 1, "E5"), (9, 3, 1, "D5"), (10, 0, 1.5, "F#5"), (10, 1.5, .5, "D5"), (10, 2, 1, "B4"), (10, 3, 1, "D5"),
        (11, 0, 2.5, "E5"), (12, 0, 1.5, "F#5"), (12, 1.5, .5, "E5"), (12, 2, 1, "D5"), (12, 3, 1, "A5"), (13, 0, 1, "G5"), (13, 1, 1, "E5"), (13, 2, 2.4, "D5")]
# ---- the harmony: (bar, beat, beats long, bass, chord)
HARMONY = [(0, 0, 4, "D3", "A3 D4 F#4"), (1, 0, 4, "B2", "B3 D4 F#4"), (2, 0, 4, "G2", "B3 D4 G4"), (3, 0, 4, "A2", "A3 C#4 E4"), (4, 0, 4, "D3", "A3 D4 F#4"),
           (5, 0, 2, "G2", "B3 D4 G4"), (5, 2, 2, "A2", "C#4 E4 A4"), (6, 0, 4, "B2", "B3 D4 F#4"), (7, 0, 4, "G2", "B3 D4 G4"), (8, 0, 2, "E2", "B3 E4 G4"), (8, 2, 2, "A2", "C#4 E4 A4"),
           (9, 0, 4, "D3", "A3 D4 F#4"), (10, 0, 2, "B2", "B3 D4 F#4"), (10, 2, 2, "G2", "B3 D4 G4"), (11, 0, 1.5, "A2", "A3 D4 E4"), (11, 1.5, 1, "A2", "A3 C#4 E4"),
           (12, 0, 4, "D3", "A3 D4 F#4"), (13, 0, 2, "G2", "B3 D4 G4"), (13, 2, 2.4, "D3", "A3 D4 F#4")]
#        easy  tips  opens three  all  dive  34%  how?  lines MAP  child waits blue  end
FORCE = [0.42, 0.60, 0.62, 0.58, 0.66, 0.72, 0.42, 0.44, 0.66, 0.84, 0.50, 0.50, 0.78, 0.58]
PUSH = (1, 2, 3, 4, 5, 8, 9, 12)  # bars in which low strings move on in eighths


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
    for bar, beat, long, bass, chord in HARMONY:  # held chords, soft bows
        f, sec, att = FORCE[bar], long * BEAT + 0.6, 0.22 if bar in PUSH else 0.4
        for k, n in enumerate(chord.split()):
            m.add(play(("violas", "violas", "violins")[k], n, sec, False, att, 0.6), at(bar, beat) - 0.10, 0.022 * f, (-0.25, 0.3, -0.4)[k], 0.45)
        if bar:
            m.add(play("cellos", bass, sec, False, att, 0.6), at(bar, beat) - 0.08, 0.030 * f, 0.2, 0.35)
            low = bass[:-1] + str(int(bass[-1]) - 1)
            if bar in (5, 8, 9, 12, 13) and midi(low) >= midi("E1"):
                m.add(play("basses", low, sec, False, att, 0.6), at(bar, beat) - 0.08, 0.040 * f, 0.1, 0.25)
    for bar, beat, long, n in TUNE:  # the tune: the harp has it, the violins join where the map is on the screen
        f = FORCE[bar]
        m.add(play("harp", n, 3.0, release=0.8), at(bar, beat), 0.085 * (0.45 + 0.6 * f), 0.12, 0.5)
        if bar not in (7, 10, 11):
            m.add(play("violins", n, long * BEAT + 0.22, bar in (9, 12), 0.09, 0.22), at(bar, beat) - 0.07, 0.036 * f, -0.3, 0.5)
    for bar in range(13):  # the marimba under it: up and down the chord, never the same way in two bars that follow each other
        if bar == 6:
            continue
        way = [(0, 2, 1, 2, 3, 2, 1, 2), (0, 1, 2, 3, 2, 1, 2, 1), (3, 2, 1, 0, 1, 2, 3, 2)][bar % 3]
        for k in range(8):
            if bar == 11 and k >= 5 or bar in (7, 10) and k % 2:
                continue
            tones = chord_at(bar, k / 2)[4].split()
            n = (tones + [tones[0][:-1] + str(int(tones[0][-1]) + 1)])[way[k]]
            m.add(play("marimba", n, 1.6, release=0.4), at(bar, k / 2) + human(), 0.040 * (0.5 + 0.6 * FORCE[bar]) * (1.2 if k % 4 == 0 else 1), (-0.35, 0.35)[k % 2], 0.35)
    for bar in PUSH:
        for k in range(8):
            bass = chord_at(bar, k / 2)[3]
            m.add(play("cello strokes", bass, 0.5, False, release=0.2), at(bar, k / 2) + human(), 0.052 * FORCE[bar] * (1.3 if k % 4 == 0 else 1), 0.2, 0.3)
    drum = os.path.join("VSCO 1 Percussion/drums/bass", "bdrum_mp_1.wav")
    for bar, beat, g in [(1, 0, 1.0), (2, 0, 0.7), (4, 0, 0.7), (5, 0, 0.6), (5, 2, 0.5), (9, 0, 1.0), (9, 2, 0.5), (12, 0, 0.9), (12, 2, 0.4)]:  # a soft, low drum
        m.add(hit(drum, 2.0), at(bar, beat), 0.095 * g, 0, 0.35)
    # the picture's own: a finger on the glass, twice
    t = times(0.09)
    tap = np.sin(2 * np.pi * 1150 * t) * np.exp(-75 * t) + 0.5 * air(0.09, 1800, 5000) * np.exp(-160 * t)
    for when in (at(6), at(11, 2.55)):
        m.add(tap[:, None].repeat(2, 1), when, 0.07, 0, 0.1)


def main(out):
    m = Mix()
    compose(m)
    x = m.out()[:int(LENGTH * R)]
    x[-int(1.1 * R):] *= np.linspace(1, 0, int(1.1 * R))[:, None] ** 1.5
    x = np.tanh(x / np.abs(x).max() * 0.9)  # only the highest peaks are rounded off
    x *= 0.68 / np.abs(x).max()
    with wave.open(out, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(R)
        w.writeframes((x * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    SAMPLES = sys.argv[1]
    main(sys.argv[2])

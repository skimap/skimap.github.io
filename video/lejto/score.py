"""The music of the third cut: one tune of our own, played by recorded instruments.

  python3 video/lejto/score.py SAMPLES OUT.wav orchestra|mallets      (needs numpy and ffmpeg)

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
        (9, 0, 1.5, "D6"), (9, 1.5, .5, "C#6"), (9, 2, 1, "A5"), (9, 3, 1, "F#5"), (10, 0, 1.5, "F#5"), (10, 1.5, .5, "D5"), (10, 2, 1, "B4"), (10, 3, 1, "D5"),
        (11, 0, 2.5, "E5"), (12, 0, 1.5, "F#5"), (12, 1.5, .5, "E5"), (12, 2, 1, "D5"), (12, 3, 1, "A5"), (13, 0, 1, "B5"), (13, 1, 1, "G5"), (13, 2, 2.4, "F#5")]
# ---- the harmony: (bar, beat, beats long, bass, chord)
HARMONY = [(0, 0, 4, "D3", "A3 D4 F#4"), (1, 0, 4, "B2", "B3 D4 F#4"), (2, 0, 4, "G2", "B3 D4 G4"), (3, 0, 4, "A2", "A3 C#4 E4"), (4, 0, 4, "D3", "A3 D4 F#4"),
           (5, 0, 2, "G2", "B3 D4 G4"), (5, 2, 2, "A2", "C#4 E4 A4"), (6, 0, 4, "B2", "B3 D4 F#4"), (7, 0, 4, "G2", "B3 D4 G4"), (8, 0, 2, "E2", "B3 E4 G4"), (8, 2, 2, "A2", "C#4 E4 A4"),
           (9, 0, 4, "D3", "A3 D4 F#4"), (10, 0, 2, "B2", "B3 D4 F#4"), (10, 2, 2, "G2", "B3 D4 G4"), (11, 0, 1.5, "A2", "A3 D4 E4"), (11, 1.5, 1, "A2", "A3 C#4 E4"),
           (12, 0, 4, "D3", "A3 D4 F#4"), (13, 0, 2, "G2", "B3 D4 G4"), (13, 2, 2.4, "D3", "A3 D4 F#4")]
#        easy  tips  opens three  all  dive  34%  how?  lines MAP  child waits blue  end
FORCE = [0.35, 0.85, 0.72, 0.66, 0.86, 1.00, 0.35, 0.36, 0.80, 1.25, 0.50, 0.52, 1.08, 0.72]
DRIVE = {1: 1, 2: 1, 3: 1, 4: 2, 5: 2, 8: 2, 9: 2, 10: 0.5, 12: 2, 13: 0.5}  # how much pushes on: 0.5 a little, 1 eighths, 2 with sixteenths


def chord_at(bar, beat):
    return [h for h in HARMONY if (h[0], h[1]) <= (bar, beat + 0.01)][-1]


# ---- the players: folder, octaves between the file's name and the true note, the soft and the full recordings
PLAYERS = {"violins": ("Strings/Violin Section/susVib", 12, "v1", "v2"), "violas": ("Strings/Viola Section/susvib", 12, "v1", "v2"), "cellos": ("Strings/Cello Section/susvib", 12, "v1", "v3"),
           "basses": ("Strings/Solo Contrabass/SusVib", 12, "v1", "v3"), "cello strokes": ("Strings/Cello Section/spic", 12, "v1", "v2"), "viola strokes": ("Strings/Viola Section/spic", 12, "v1", "v2"),
           "harp": ("Strings/Harp", 0, "", ""), "marimba": ("Percussion/Marimba", 12, "", ""), "horn": ("Brass/F Horn/sus", 12, "v2", "v3"), "plucked bass": ("Strings/Solo Contrabass/Pizz", 12, "v3", "v3")}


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


# ---- the mallets, the soft drum and the shaker of the second cut (../sound.py), made from sine waves and noise
def mallet(note, sec=1.8):
    t, f = times(sec), 440 * 2 ** ((midi(note) - 69) / 12)
    x = np.sin(2 * np.pi * f * t) * np.exp(-3.0 * t) + 0.28 * np.sin(4 * np.pi * f * t) * np.exp(-6 * t) + 0.10 * np.sin(8 * np.pi * f * t) * np.exp(-16 * t)
    return (x * np.minimum(1, t / 0.004) * np.minimum(1, (sec - t) / 0.05))[:, None].repeat(2, 1)


def kick():
    t = times(0.4)
    return (np.sin(2 * np.pi * (46 * t + 60 / 28 * (1 - np.exp(-28 * t)))) * np.exp(-9 * t) * np.minimum(1, t / 0.002) * np.minimum(1, (0.4 - t) / 0.03))[:, None].repeat(2, 1)


def air(sec, low, high):
    n = int(sec * R)
    f, k = np.fft.rfft(rng.standard_normal(n)), np.fft.rfftfreq(n, 1 / R)
    x = np.fft.irfft(f * np.exp(-(np.log(np.maximum(k, 1) / np.sqrt(low * high)) / np.log(high / low)) ** 2 * 3), n)
    return x / np.abs(x).max()


def shaker():
    t = times(0.08)
    return (air(0.08, 5000, 11000) * np.minimum(1, t / 0.012) * np.exp(-50 * t) * np.minimum(1, (0.08 - t) / 0.01))[:, None].repeat(2, 1)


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


def compose(m, orchestra):
    human = lambda s=0.006: float(rng.uniform(-s, s))
    for bar, beat, long, bass, chord in HARMONY:  # held chords
        f, sec = FORCE[bar], long * BEAT + 0.45
        full = f > 0.75 and orchestra
        att = 0.10 if DRIVE.get(bar, 0) >= 1 else 0.35
        g = 0.024 * f ** 1.25 * (1 if orchestra else 0.7)
        for k, n in enumerate(chord.split()):
            m.add(play(("violas", "violas", "violins")[k], n, sec, full, att, 0.5), at(bar, beat) - 0.05, g, (-0.25, 0.3, -0.4)[k], 0.4)
        if bar:
            m.add(play("cellos", bass, sec, full, att, 0.5), at(bar, beat) - 0.04, 1.35 * g, 0.2, 0.3)
            low = bass[:-1] + str(int(bass[-1]) - 1)
            if DRIVE.get(bar, 0) >= 1 and midi(low) >= midi("E1"):
                m.add(play("basses", low, sec, full, att, 0.5), at(bar, beat) - 0.04, 1.3 * g, 0.1, 0.2)
    for bar, beat, long, n in TUNE:  # the tune
        f, alone = FORCE[bar], bar in (7, 10)
        if orchestra and not alone:
            m.add(play("violins", n, long * BEAT + 0.16, f > 0.7, 0.05, 0.16), at(bar, beat) - 0.05, 0.066 * f, -0.3, 0.4)
            if bar in (9, 12):  # and an octave lower, by the horn
                m.add(play("horn", n[:-1] + str(int(n[-1]) - 1), long * BEAT + 0.12, True, 0.03, 0.14), at(bar, beat) - 0.03, 0.040, 0.25, 0.5)
        if alone or not orchestra or bar in (4, 12, 13):
            m.add(play("harp", n, 3.0, release=0.8) if orchestra else mallet(n), at(bar, beat), (0.10 if orchestra else 0.20) * (0.55 + 0.55 * f), 0.15, 0.5)
            if not orchestra and bar in (9, 12):
                m.add(mallet(n[:-1] + str(int(n[-1]) - 1)), at(bar, beat), 0.16, -0.15, 0.4)
    for bar in range(14):  # the figure under it: up and down the chord, never the same way in two bars that follow each other
        if bar in (6, 13):
            continue
        d = DRIVE.get(bar, 0)
        way = [(0, 2, 1, 2, 3, 2, 1, 2), (0, 1, 2, 3, 2, 1, 2, 1), (3, 2, 1, 0, 1, 2, 3, 2)][bar % 3]
        for k in range(16 if d == 2 and not orchestra and bar in (5, 8, 9) else 8):
            beat = k / (4 if d == 2 and not orchestra and bar in (5, 8, 9) else 2)
            if bar == 11 and beat >= 2.5 or bar in (7, 10) and k % 2 and not orchestra:
                continue
            _, _, _, bass, chord = chord_at(bar, beat)
            tones = chord.split()
            n = (tones + [tones[0][:-1] + str(int(tones[0][-1]) + 1)])[way[k % 8]]
            n = n if orchestra else n[:-1] + str(int(n[-1]) + 1)
            x = play("marimba", n, 1.6, release=0.4) if orchestra else mallet(n, 1.3)
            swell = 0.7 + 0.5 * beat / 4 if bar in (5, 8) else 1
            m.add(x, at(bar, beat) + human(), (0.050 if orchestra else 0.085) * (0.5 + 0.6 * FORCE[bar]) * swell * (1.25 if k % 4 == 0 else 1), (-0.35, 0.35)[k % 2], 0.35)
        if bar == 0:  # two notes lead in
            for b, n in ((-0.5, "A4"), ):
                m.add(play("marimba", n, 1.6, release=0.4) if orchestra else mallet(n), at(0, b), 0.05, 0.3, 0.4)
        # low strings push on
        for k in range(8 if d >= 1 else 0):
            _, _, _, bass, chord = chord_at(bar, k / 2)
            n = [bass, bass, bass[:-1] + str(int(bass[-1]) + 1), bass][k % 4] if bar % 2 else bass
            swell = 0.75 + 0.45 * k / 8 if bar in (5, 8) else 1
            if orchestra:
                m.add(play("cello strokes", n, 0.55, True, release=0.2), at(bar, k / 2) + human(), 0.050 * FORCE[bar] * swell * (1.35 if k % 4 == 0 else 1), 0.2, 0.25)
            elif k % 2 == 0:
                m.add(play("plucked bass", n, 0.9, True, release=0.3), at(bar, k / 2), 0.12 * FORCE[bar], 0, 0.12)
        if orchestra and d == 2:
            for k in range(16):
                tones = chord_at(bar, k / 4)[4].split()
                swell = 0.6 + 0.6 * k / 16 if bar in (5, 8) else 0.9
                m.add(play("viola strokes", tones[(2, 1, 0, 1)[k % 4]], 0.3, True, release=0.12), at(bar, k / 4) + human(), 0.022 * swell * (1.4 if k % 4 == 0 else 1), -0.2, 0.3)
    # drums
    big, soft, low = "VSCO 1 Percussion/drums/bass/bdrum_ff_1.wav", "VSCO 1 Percussion/drums/bass/bdrum_mp_1.wav", "VSCO 1 Percussion/drums/tenor/tenor_lower/tenor_mf_%d.wav"
    for bar, g in ((1, 1.0), (2, 0.8), (4, 0.7), (5, 0.6), (6, 0.35), (9, 1.15), (12, 1.0)):
        m.add(hit(big), at(bar), (0.15 if orchestra else 0.09) * g, 0, 0.3)
    for bar, d in DRIVE.items():
        for beat in (0, 1, 2, 3):
            if orchestra:
                if beat == 2 or beat == 0 and bar in (3, 8, 13):
                    m.add(hit(soft, 1.5), at(bar, beat), 0.075 * min(1, d) * FORCE[bar], 0, 0.3)
                if d == 2:
                    for h in (0.5, 0.75) if beat % 2 else (0.5,):
                        m.add(hit(low % (1 + beat), 0.7), at(bar, beat + h) + human(), 0.034 * FORCE[bar], (-0.35, 0.35)[beat % 2], 0.35)
            else:
                if beat % 2 == 0:
                    m.add(kick(), at(bar, beat), 0.36 * min(1, d) * FORCE[bar], 0, 0.05)
                if d >= 1:
                    m.add(shaker(), at(bar, beat + 0.5), 0.05, 0.25, 0.1)
                    if d == 2:
                        m.add(shaker(), at(bar, beat + 0.75), 0.028, -0.2, 0.1)
    # a cymbal rolls up into the map and into the blue way
    roll = read(os.path.join(SAMPLES, "VSCO 1 Percussion/varMetal/Cymbals/susp/susp_hit_softmall_roll2_cresc.wav"))
    for bar, sec, g in ((9, 2.0, 0.055), (12, 0.65, 0.030), (2, 1.0, 0.020)):
        n = int(sec * R)
        m.add(roll[:n] / np.abs(roll[:n]).max() * (np.linspace(0, 1, n) ** 2 * np.minimum(1, (n - np.arange(n)) / (0.05 * R)))[:, None], at(bar) - sec, g * 3.0, 0, 0.5)
    for bar, g in ((9, 1.0), (12, 0.6)):
        m.add(hit("VSCO 1 Percussion/varMetal/Cymbals/susp/susp_hit_softmall_f.wav", 5), at(bar), 0.022 * g, 0.1, 0.4)
    # the picture's own: a finger on the glass, twice
    t = times(0.09)
    tap = np.sin(2 * np.pi * 1150 * t) * np.exp(-75 * t) + 0.5 * air(0.09, 1800, 5000) * np.exp(-160 * t)
    for when in (at(6), at(11, 2.55)):
        m.add(tap[:, None].repeat(2, 1), when, 0.13, 0, 0.1)


def main(out, orchestra):
    m = Mix()
    compose(m, orchestra)
    x = m.out()[:int(LENGTH * R)]
    x[-int(1.1 * R):] *= np.linspace(1, 0, int(1.1 * R))[:, None] ** 1.5
    x = np.tanh(x / np.abs(x).max() * 1.35)  # only the highest peaks are rounded off
    x *= 0.80 / np.abs(x).max()
    with wave.open(out, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(R)
        w.writeframes((x * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    SAMPLES = sys.argv[1]
    main(sys.argv[2], sys.argv[3] == "orchestra")

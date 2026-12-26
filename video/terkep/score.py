"""The music of the film "A térkép": a soft piano with a cello and a double bass under it. Calm on purpose, and quiet where runs are missing.

  python3 video/terkep/score.py SAMPLES OUT.wav      (needs numpy, scipy and ffmpeg)

SAMPLES is the node_modules folder of (npm install) @audio-samples/piano-mp3-velocity6 tonejs-instrument-cello-mp3 tonejs-instrument-contrabass-mp3.
The length and the places of the scenes come from renders/terkep.json, which render.mjs writes: run that first.
"""
import glob
import json
import os
import pathlib
import re
import subprocess
import sys
import wave
from functools import lru_cache

import numpy as np
from scipy.signal import butter, sosfilt

R = 48000
SAMPLES, OUT = sys.argv[1:3]
film = json.loads((pathlib.Path(__file__).parent.parent / "renders/terkep.json").read_text())
beats, LENGTH = film["beats"], film["length"]
start = lambda word: next(b["at"] for b in beats if word in b["h"])
BARS = round((LENGTH - 4) / 2.8)
BEAT = (LENGTH - 4) / BARS / 4  # near 86 a minute; the last chord has four seconds to ring
rng = np.random.default_rng(7)
NAMES = {n: i for i, n in enumerate("C C# D D# E F F# G G# A A# B".split())}
midi = lambda n: NAMES[n[:-1]] + 12 * (int(n[-1]) + 1)

FOLDER = {"piano": "@audio-samples/piano-mp3-velocity6/audio", "cello": "tonejs-instrument-cello-mp3", "bass": "tonejs-instrument-contrabass-mp3"}


@lru_cache(None)
def have(who):
    out = {}
    for f in glob.glob(os.path.join(glob.escape(SAMPLES), FOLDER[who], "*.mp3")):
        m = re.match(r"([A-G])(#|s)?(\d)(v\d+)?\.mp3$", os.path.basename(f))
        if m:
            out[midi(m[1] + ("#" if m[2] else "") + m[3])] = f
    return out


@lru_cache(None)
def read(f):
    b = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-f", "f32le", "-ac", "2", "-ar", str(R), "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(b, "<f4").reshape(-1, 2).astype(float)
    loud = np.abs(x).max(1)
    x = x[max(0, int(np.argmax(loud > 0.1 * loud.max())) - 120):]
    w = min(len(x), R // 2)
    return x / np.sqrt((x[:w] ** 2).mean())


def note(who, n, sec, attack=0.003, release=0.3):
    files = have(who)
    near = min(files, key=lambda k: (abs(k - n), k))
    x, step = read(files[near]), 2 ** ((n - near) / 12)
    i = np.arange(min(int(sec * R), int((len(x) - 2) / step))) * step
    j = i.astype(int)
    y = x[j] + (x[j + 1] - x[j]) * (i - j)[:, None]
    t = np.arange(len(y)) / R
    return y * (np.minimum(1, t / attack) * np.clip((len(y) / R - t) / release, 0, 1))[:, None]


dry = np.zeros((int((LENGTH + 5) * R), 2))
wet = np.zeros_like(dry)


def put(x, when, gain, pan=0.0, room=0.35):
    i = max(0, int(when * R))
    n = min(len(x), len(dry) - i)
    if n > 0:
        y = gain * x[:n] * [np.sqrt(1 - pan), np.sqrt(1 + pan)]
        dry[i:i + n] += y
        wet[i:i + n] += room * y


# bass note, the four notes of the broken chord, the cello's two long notes
A = [("F2", "F3 C4 G4 A4", "A3"), ("E2", "G3 C4 E4 G4", "G3"), ("D2", "F3 A3 D4 E4", "F3"), ("A#1", "F3 A#3 D4 A4", "D3")]
B = [("G2", "G3 A#3 D4 F4", "D3"), ("A2", "G3 C4 E4 G4", "E3"), ("A#1", "F3 A#3 D4 F4", "F3"), ("C2", "G3 C4 D4 G4", "G3")]
# the tune, four bars each: (beat within the four bars, note)
TUNE_A = [(0, "C5"), (1.5, "A4"), (2, "G4"), (4, "G4"), (5.5, "C5"), (6, "E5"), (8, "D5"), (9.5, "C5"), (10, "A4"), (12, "A#4"), (13, "A4"), (14, "F4")]
TUNE_B = [(0, "D5"), (1, "F5"), (2.5, "D5"), (4, "E5"), (5.5, "D5"), (6, "C5"), (8, "D5"), (9.5, "F5"), (10, "A5"), (12, "G5"), (14, "E5")]
missing, asks, steps, end = start("8 pályáról"), start("Rögzíted"), start("1. Töltsd"), start("siterkep.hu")
saved = start("Mentsd el")


def force(t):
    """How full the music is: 0 is a single line, 1 is everybody."""
    marks = [(0, 0.25), (6, 0.5), (20, 0.65), (saved - 1, 0.8), (saved + 0.5, 0.45), (missing - 0.5, 0.55), (missing, 0.0), (asks, 0.1), (steps, 0.55), (steps + 14, 0.8), (end - 1, 0.95), (LENGTH, 0.9)]
    return float(np.interp(t, *zip(*marks)))


for bar in range(BARS):
    bass, broken, long = (B if bar // 4 % 3 == 2 else A)[bar % 4]
    t0 = bar * 4 * BEAT
    f = force(t0 + 0.2)
    broken = [midi(n) for n in broken.split()]
    put(note("cello", midi(long), 4 * BEAT + 0.8, 0.6, 0.9), t0 - 0.1, 0.012 + 0.022 * f, -0.25, 0.6)
    if f > 0.4:
        put(note("cello", midi(long) + 12 - (12 if midi(long) > 55 else 5), 4 * BEAT + 0.8, 0.7, 0.9), t0 - 0.1, 0.016 * f, 0.3, 0.6)
        put(note("bass", midi(bass) if midi(bass) >= 28 else midi(bass) + 12, 3.6 * BEAT, 0.03, 0.5), t0, 0.045 * f, 0.05, 0.2)
    put(note("piano", midi(bass) + (12 if f < 0.4 else 0), 4 * BEAT + 1, release=0.8), t0, 0.034 + 0.025 * f, -0.2)
    for k in range(8):  # the broken chord, up and down
        if f < 0.05 or f < 0.4 and k % 2:
            continue
        n = broken[(0, 1, 2, 3, 2, 3, 1, 2)[k]]
        put(note("piano", n, 1.9, release=0.7), t0 + k * BEAT / 2 + rng.uniform(-0.008, 0.008), (0.020 + 0.018 * f) * (1.2 if k % 4 == 0 else 0.9), (-0.3, 0.25)[k % 2], 0.45)
for part in range(BARS // 4 + 1):
    for b, n in TUNE_B if part % 3 == 2 else TUNE_A:
        t = (part * 16 + b) * BEAT
        if t > BARS * 4 * BEAT - 0.1 or part == 0 and b < 8:
            continue
        f = force(t)
        if f < 0.05 and b % 4:
            continue
        put(note("piano", midi(n), 2.6, release=0.9), t + rng.uniform(-0.01, 0.01), 0.050 + 0.030 * f, 0.1, 0.55)
        if f > 0.7:
            put(note("piano", midi(n) + 12, 2.0, release=0.8), t + 0.012, 0.014 * f, 0.3, 0.7)
last = BARS * 4 * BEAT
for n, g in (("F1", 0.05), ("F2", 0.05), ("C4", 0.04), ("G4", 0.035), ("A4", 0.045), ("C5", 0.05), ("F5", 0.03)):
    put(note("piano", midi(n), 5, release=2.5), last + 0.02 * rng.uniform(0, 1), g, 0, 0.6)
put(note("cello", midi("F3"), 4.2, 0.4, 2), last - 0.05, 0.03, -0.2, 0.6)

# a room, and the hammers a little further away
t = np.arange(int(2.4 * R)) / R
size = len(dry) + len(t)
x = dry.copy()
for c in range(2):
    tail = sosfilt(butter(2, [180, 4200], "band", fs=R, output="sos"), rng.standard_normal(len(t))) * np.exp(-2.7 * t) * np.minimum(1, t / 0.02)
    x[:, c] += np.fft.irfft(np.fft.rfft(wet[:, c], size) * np.fft.rfft(tail / np.sqrt((tail ** 2).sum()), size), size)[:len(x)]
x = sosfilt(butter(1, 5200, "low", fs=R, output="sos"), x, axis=0)[:int(LENGTH * R)]
x *= np.clip((LENGTH - np.arange(len(x)) / R) / 1.6, 0, 1)[:, None]
x = np.tanh(x / np.abs(x).max() * 1.15)
x *= 0.7 / np.abs(x).max()
with wave.open(OUT, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(R)
    w.writeframes((x * 32767).astype("<i2").tobytes())
print(f"{BARS} bars, {60 / BEAT:.1f} beats a minute")

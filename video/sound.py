"""The music and the sounds of the film, made here from sine waves and noise: nothing in them is anyone else's.

  python3 video/sound.py OUT.wav SECONDS cues.json      (needs numpy)

cues.json: [{"t": 1.45, "s": "slide"}, {"t": 2.0, "s": "draw", "len": 2.6}, ...]
Sounds: slide (a picture comes in), tap (a finger), count (a number changes), draw (a line draws itself),
quiet (no beat for `len` seconds, half the notes).
The music is 120 beats a minute, so a cut on a whole second is on the beat. It ends on its home chord.
"""
import json
import sys
import wave

import numpy as np

R = 48000
rng = np.random.default_rng(7)


def times(sec):
    return np.arange(int(sec * R)) / R


def hz(note):  # MIDI note number
    return 440 * 2 ** ((note - 69) / 12)


def band(sec, low, high):
    """Noise between two pitches."""
    n = int(sec * R)
    f = np.fft.rfft(rng.standard_normal(n))
    k = np.fft.rfftfreq(n, 1 / R)
    f *= np.exp(-(np.log(np.maximum(k, 1) / np.sqrt(low * high)) / np.log(high / low)) ** 2 * 3)
    x = np.fft.irfft(f, n)
    return x / np.abs(x).max()


def pluck(note, sec=1.6):
    """A soft mallet: the note, a little of its octaves, all dying away."""
    t, f = times(sec), hz(note)
    x = np.sin(2 * np.pi * f * t) * np.exp(-3.2 * t) + 0.28 * np.sin(4 * np.pi * f * t) * np.exp(-6 * t)
    x += 0.10 * np.sin(8 * np.pi * f * t) * np.exp(-16 * t)
    return x * np.minimum(1, t / 0.004) * np.minimum(1, (sec - t) / 0.05)


def pad(notes, sec):
    t = times(sec)
    x = sum(np.sin(2 * np.pi * hz(n) * (1 + d) * t + n + 90 * d) / (1 + 0.5 * h) / (h + 1)
            for n in notes for d in (-0.0016, 0.0016) for h, n in ((0, n), (1, n + 12)))
    return x / len(notes) * np.minimum(1, t / 0.7) * np.minimum(1, (sec - t) / 0.7)


def kick():
    t = times(0.32)
    return np.sin(2 * np.pi * (46 * t + 60 / 28 * (1 - np.exp(-28 * t)))) * np.exp(-11 * t) * np.minimum(1, t / 0.002)


def shaker():
    x = band(0.07, 5000, 11000)
    t = times(0.07)
    return x * np.minimum(1, t / 0.012) * np.exp(-55 * t)


# D, A over C sharp, B minor, G: two seconds each.
CHORDS = [(50, (62, 66, 69)), (49, (61, 64, 69)), (47, (62, 66, 71)), (43, (62, 67, 71))]


class Mix:
    def __init__(self, sec):
        self.x = np.zeros((int((sec + 3) * R), 2))
        self.sec = sec

    def add(self, x, at, gain, pan=0.0):
        i = int(at * R)
        n = min(len(x), len(self.x) - i)
        if n > 0:
            self.x[i:i + n] += gain * x[:n, None] * [np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2)]


def echo(x, wet=0.22):
    """A small room: a few quieter and quieter repeats, swapped from side to side."""
    out = x.copy()
    for k, (d, g) in enumerate(((0.031, 0.5), (0.053, 0.42), (0.089, 0.34), (0.375, 0.30), (0.75, 0.14))):
        n = int(d * R)
        out[n:] += wet * 2 * g * (x[:-n, ::-1] if k % 2 else x[:-n])
    return out


def music(sec, quiet=()):
    m, beats = Mix(sec), Mix(sec)
    home = int(np.ceil(sec / 2)) - 1  # the last two seconds stand on the first chord
    for c in range(home + 1):
        at = c * 2.0
        bass, notes = CHORDS[0 if c == home else c % 4]
        m.add(pad(notes, 2.9), at, 0.075)
        m.add(pad([bass], 2.6), at, 0.06)
        for k in range(8):  # eighth notes up and down the chord
            hushed = any(a <= at + k * 0.25 < b for a, b in quiet)
            if c == home and k > 4 or (c == 0 or hushed) and k % 2:
                continue
            n = notes[(0, 1, 2, 1, 2, 0, 1, 2)[k]] + (12 if k in (2, 4, 7) else 0)
            m.add(pluck(n), at + k * 0.25, 0.17 if k % 4 else 0.23, (-0.35, 0.35)[k % 2])
        if 0 < c < home and not any(a <= at < b for a, b in quiet):
            for k in range(4):
                if k % 2 == 0:
                    beats.add(kick(), at + k * 0.5, 0.26)
                beats.add(shaker(), at + k * 0.5 + 0.25, 0.05, 0.25)
    if home > 0:
        beats.add(kick(), home * 2.0, 0.26)
    return echo(m.x) + beats.x


def cue(kind, length=None):
    if kind == "slide":  # air: rises fast, sinks slowly
        t = times(0.75)
        return band(0.75, 350, 1500) * np.minimum(1, t / 0.16) ** 2 * np.exp(-5.5 * np.maximum(0, t - 0.16)), 0.13
    if kind == "tap":
        t = times(0.09)
        return (np.sin(2 * np.pi * 1150 * t) * np.exp(-75 * t) + 0.5 * band(0.09, 1800, 5000) * np.exp(-160 * t)), 0.20
    if kind == "count":  # two small bells of the home chord
        x = np.zeros(int(1.7 * R))
        for k, n in enumerate((86, 90)):
            p = pluck(n, 1.4)
            i = int(k * 0.09 * R)
            x[i:i + len(p)] += p
        return x, 0.13
    if kind == "draw":  # a ski on snow, for as long as the line grows
        t = times(length)
        return (band(length, 1400, 5200) * (0.75 + 0.25 * np.sin(2 * np.pi * 1.1 * t - 1.4))
                * np.minimum(1, t / 0.35) * np.minimum(1, (length - t) / 0.45)), 0.06
    raise SystemExit(f"no such sound: {kind}")


def main(out, sec, cues):
    x = music(sec, [(c["t"], c["t"] + c["len"]) for c in cues if c["s"] == "quiet"])
    for c in cues:
        if c["s"] == "quiet":
            continue
        s, gain = cue(c["s"], c.get("len"))
        m = Mix(sec)
        m.add(s, c["t"], gain * 1.4)
        x += m.x
    n = int(sec * R)
    x = x[:n]
    x[-int(0.9 * R):] *= np.linspace(1, 0, int(0.9 * R))[:, None] ** 1.5
    x = np.tanh(x * 1.1)
    x *= 0.7 / np.abs(x).max()
    with wave.open(out, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(R)
        w.writeframes((x * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    main(sys.argv[1], float(sys.argv[2]), json.load(open(sys.argv[3])))

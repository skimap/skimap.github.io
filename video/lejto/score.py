"""The music and the sounds of the third cut, made here from sine waves and noise: nothing in them is anyone else's.

  python3 video/lejto/score.py OUT.wav      (needs numpy)

Written along the picture, not in a loop: every chord is named once, with its second. 120 beats a minute.
"""
import sys
import wave

import numpy as np

R = 48000
LENGTH = 37.5
rng = np.random.default_rng(11)
NOTE = {n: i for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "Bb", "B"])}


def times(sec):
    return np.arange(int(sec * R)) / R


def hz(name):
    """'D3' as a frequency."""
    return 440 * 2 ** ((NOTE[name[:-1]] + 12 * (int(name[-1]) + 1) - 69) / 12)


def ends(t, sec, a, r):
    return np.minimum(1, t / a) * np.clip((sec - t) / r, 0, 1)


def noise(sec, low, high):
    n = int(sec * R)
    f, k = np.fft.rfft(rng.standard_normal(n)), np.fft.rfftfreq(n, 1 / R)
    f *= np.exp(-(np.log(np.maximum(k, 1) / np.sqrt(low * high)) / np.log(high / low)) ** 2 * 3)
    x = np.fft.irfft(f, n)
    return x / np.abs(x).max()


def strings(f, sec, bright=4.0, attack=0.5, release=0.6, swell=0.0):
    """A small section of players: a few saws a little apart, darker the lower `bright`."""
    t, x = times(sec), 0
    level = ends(t, sec, attack, release) * (1 + swell * t / sec)
    for d, v in ((-0.0021, 5.1), (0.0004, 4.7), (0.0024, 5.5)):
        ph = 2 * np.pi * f * (1 + d) * t + 0.035 * f / 220 * np.sin(2 * np.pi * v * t + d * 900)
        for h in range(1, 12):
            if f * h < 9000:
                x = x + np.sin(h * ph + d * 3000 * h) / h * np.exp(-(h - 1) / bright)
    return x / 3 * level


def bow(f, sec=0.24, bright=3.5):
    """One short stroke of low strings."""
    t = times(sec)
    x = sum(np.sin(2 * np.pi * f * h * (1 + d) * t) / h * np.exp(-(h - 1) / bright - h * 2.2 * t) for h in range(1, 14) for d in (-0.0015, 0.0018))
    return (x + 0.12 * noise(sec, 900, 3200) * np.exp(-60 * t)) / 2 * ends(t, sec, 0.008, 0.09) * np.exp(-5 * t)


def piano(f, sec=2.6):
    t = times(sec)
    x = sum(np.sin(2 * np.pi * f * h * (1 + 0.0004 * h * h) * t) * a * np.exp(-(1.3 + 0.9 * h) * t) for h, a in ((1, 1), (2, 0.42), (3, 0.2), (4, 0.09), (5, 0.05)))
    return x * ends(t, sec, 0.003, 0.2)


def drum(f0=88, f1=44, sec=1.1, decay=4.5):
    t = times(sec)
    x = np.sin(2 * np.pi * (f1 * t + (f0 - f1) / 18 * (1 - np.exp(-18 * t)))) * np.exp(-decay * t)
    return (x + 0.10 * noise(sec, 120, 700) * np.exp(-22 * t)) * ends(t, sec, 0.002, 0.1)


def rise(sec, low, high):
    """Air that climbs: from a low rush to a high one."""
    t = times(sec) / sec
    x = sum(noise(sec, c / 1.5, c * 1.5) * np.exp(-((t - k) / 0.24) ** 2) for k, c in zip(np.linspace(0, 1, 6), np.geomspace(low, high, 6)))
    return x * t ** 1.6 * np.clip((1 - t) / 0.06, 0, 1)


def fall(sec, high=2200, low=300):
    t = times(sec) / sec
    return sum(noise(sec, c / 1.5, c * 1.5) * np.exp(-((t - k) / 0.22) ** 2) for k, c in zip(np.linspace(0, 1, 5), np.geomspace(high, low, 5))) * np.minimum(1, t / 0.12) * (1 - t) ** 1.7


class Mix:
    def __init__(self):
        self.dry, self.wet = np.zeros((int((LENGTH + 5) * R), 2)), np.zeros((int((LENGTH + 5) * R), 2))

    def add(self, x, at, gain, pan=0.0, room=0.35):
        i = int(at * R)
        n = min(len(x), len(self.dry) - i)
        s = gain * x[:n, None] * [np.sqrt((1 - pan) / 2), np.sqrt((1 + pan) / 2)]
        self.dry[i:i + n] += s
        self.wet[i:i + n] += s * room

    def out(self):
        """A hall of two and a half seconds."""
        t = times(2.6)
        n = len(self.dry) + len(t)
        x = self.dry.copy()
        for c in range(2):
            h = noise(2.6, 250, 4500) * np.exp(-2.7 * t) * np.minimum(1, t / 0.02)
            h /= np.sqrt((h ** 2).sum())
            x[:, c] += np.fft.irfft(np.fft.rfft(self.wet[:, c], n) * np.fft.rfft(h, n), n)[:len(x)]
        return x


# second, bass, the chord above it, how bright, how loud. No turn comes back.
CHORDS = [
    (0.0, "D2", "A3 D4", 1.2, 0.35),              # an easy blue slope: almost nothing
    (3.25, "Bb1", "D3 F3 Bb3 E4", 3.0, 1.0),      # it turns steep
    (5.95, "F2", "C4 F4 A4", 3.0, 0.85),          # the map opens
    (8.6, "G2", "Bb3 D4 G4", 1.8, 0.6),
    (10.0, "A2", "C4 E4 A4", 2.0, 0.65),
    (11.3, "D2", "A3 D4 F4", 2.6, 0.75),          # all of it in colours
    (13.4, "C2", "G3 C4 E4", 3.0, 0.85),          # down into it
    (15.2, "Bb1", "F3 Bb3 D4", 3.4, 0.95),
    (16.15, "A1", "E3 A3 D4", 1.6, 0.7),          # 34 %
    (18.7, "D2", "A3", 1.0, 0.4),                 # how does it know?
    (21.4, "Bb1", "F3 D4", 2.0, 0.6),             # one after the other leaves a line
    (23.0, "C2", "G3 E4", 2.8, 0.85),
    (24.3, "F1", "A3 C4 F4 A4", 4.2, 1.15),       # and they are the map
    (26.2, "E2", "G3 C4 G4", 3.4, 0.95),
    (27.5, "D2", "F3 A3 E4", 1.8, 0.6),           # with a child?
    (29.4, "G1", "D3 Bb3 F4", 1.8, 0.65),
    (30.9, "A1", "D3 G3 E4", 2.2, 0.7),           # waits for the finger
    (32.45, "D2", "F#3 A3 D4 F#4", 3.6, 1.0),     # blue all the way
    (34.6, "G1", "D3 B3 G4", 2.6, 0.75),
    (35.9, "D2", "A3 D4 F#4", 2.0, 0.7),
]


def main(out):
    m = Mix()
    for i, (at, bass, notes, bright, loud) in enumerate(CHORDS):
        end = CHORDS[i + 1][0] if i + 1 < len(CHORDS) else LENGTH + 1.5
        sec = end - at + 0.7
        att = 0.12 if at in (3.25, 5.95, 24.3, 32.45) else 0.45
        for k, n in enumerate(notes.split()):
            m.add(strings(hz(n), sec, bright, att, 0.8, 0.25), at, 0.052 * loud, (-0.5, 0.35, -0.15, 0.55)[k % 4])
        m.add(strings(hz(bass), sec, 1.6, att, 0.7), at, 0.10 * loud, 0, 0.15)
        m.add(strings(hz(bass) * 2, sec, 2.2, att, 0.7), at, 0.05 * loud, 0.1, 0.2)

    chord = lambda t: [c for c in CHORDS if c[0] <= t + 0.02][-1]
    # Low strings that push on, only where the film moves: figures of their own, never the same bar twice in a row.
    FIG = {(6.5, 8.5): "0..0..0.", (9.5, 11.25): "0.0.0.0.", (11.5, 16.0): "0.0.1.0.0.2.0.1.", (22.0, 24.25): "00100201", (24.5, 27.25): "0010200120102010", (32.5, 36.0): "0.1.2.1.0.2.1.2."}
    for (a, b), fig in FIG.items():
        for j in range(int(round((b - a) * 8))):  # sixteenths
            step, t = fig[j % len(fig)], a + j / 8
            if step == ".":
                continue
            _, bass, notes, bright, _ = chord(t)
            tones = [hz(bass) * 2, hz(bass) * 3, hz(notes.split()[0])]
            grow = 0.75 + 0.5 * (t - a) / (b - a)
            m.add(bow(tones[int(step)]), t + rng.uniform(-0.006, 0.006), 0.17 * grow * (1.25 if j % 8 == 0 else 1), (-0.25, 0.25)[j % 2], 0.22)
    # A piano, a few notes only
    for at, n, g in [(0.0, "D5", 1), (0.75, "A4", .7), (1.5, "F#5", .8), (2.25, "D5", .7), (6.0, "A5", .9), (6.75, "C6", .6), (9.3, "D5", 1), (9.72, "F5", 1), (10.14, "A5", 1.1),
                     (19.4, "A4", .9), (20.15, "D5", .8), (20.9, "E5", .8), (24.3, "F5", 1), (24.3, "A5", .8), (25.3, "C6", .8), (26.2, "G5", .7), (28.0, "E5", .9), (28.75, "D5", .6), (29.4, "Bb4", .8), (30.9, "G4", .6),
                     (32.45, "F#5", 1.1), (32.45, "A5", .7), (33.2, "D6", .7), (34.6, "B5", .7), (35.9, "A5", .8), (35.9, "D5", .7), (36.4, "F#5", .5)]:
        m.add(piano(hz(n)), at, 0.095 * g, 0.12, 0.7)
    # Drums: the slope tips, the map opens, the many lines
    for at, g in [(3.25, 1.0), (3.75, 0.45), (5.95, 0.9), (11.3, 0.6), (13.4, 0.5), (14.4, 0.4), (15.2, 0.6), (15.65, 0.4), (24.3, 1.15), (25.3, 0.6), (26.2, 0.8), (26.95, 0.4), (32.45, 0.9), (34.6, 0.5)]:
        m.add(drum(), at, 0.62 * g, 0, 0.3)
    for j in range(9):
        m.add(drum(130, 78, 0.5, 9), 23.15 + j * 0.125, 0.05 + 0.018 * j, (-0.3, 0.3)[j % 2], 0.4)
    # Sixteen lines, sixteen notes: each phone adds one
    for i, n in enumerate("D4 F4 A4 Bb4 C5 D5 F5 G5 A5 Bb5 C6 D6 E6 F6 G6 A6".split()):
        m.add(piano(hz(n), 1.6), 21.55 + i * 0.12, 0.085, -0.6 + 0.08 * i, 0.8)
    # The picture's own sounds
    ski = lambda sec: noise(sec, 1500, 5200) * (0.75 + 0.25 * np.sin(2 * np.pi * 1.1 * times(sec))) * ends(times(sec), sec, 0.35, 0.5)
    m.add(ski(3.3), 0, 0.035); m.add(noise(2.4, 1100, 6000) * ends(times(2.4), 2.4, 0.08, 1.4), 3.3, 0.085, 0.1); m.add(ski(2.2), 19.4, 0.05)
    m.add(rise(1.3, 200, 2600), 2.0, 0.10); m.add(rise(1.0, 250, 3200), 4.95, 0.12); m.add(rise(2.2, 160, 3400), 22.1, 0.17); m.add(rise(1.9, 250, 1700), 13.5, 0.10)
    for at in (5.9, 8.6, 11.3, 18.6, 24.3, 27.35):
        m.add(fall(1.0), at, 0.09, (-0.3, 0.3)[int(at) % 2])
    for at in (16.1, 31.7):
        t = times(0.09)
        m.add(np.sin(2 * np.pi * 1150 * t) * np.exp(-75 * t) + 0.5 * noise(0.09, 1800, 5000) * np.exp(-160 * t), at, 0.24, 0, 0.1)
    x = m.out()[:int(LENGTH * R)]
    x[-int(1.2 * R):] *= np.linspace(1, 0, int(1.2 * R))[:, None] ** 1.4
    x = np.tanh(x / np.abs(x).max() * 1.9)
    x *= 0.72 / np.abs(x).max()
    with wave.open(out, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(R)
        w.writeframes((x * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    main(sys.argv[1])

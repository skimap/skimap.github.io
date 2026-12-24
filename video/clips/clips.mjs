// The four short clips: what is said, which take is shown when, and what the camera does. Seconds are the clip's own.
// A bar of the music is 2.7 s (score.py); a clip is seven bars and runs into itself.
export const L = 18.9
const B = (bar, beat = 0) => 0.45 + 2.7 * bar + 0.675 * beat
export const CLOSE = B(5, 3)
const [ONE, TWO, THREE] = [B(0, 3), B(2, 1), B(3, 3)]

// A window: `take` in video/footage; `run`: [second, picture of the take] with t.tap[i] and t.last known, even in between;
// `cam`: [second, seconds it takes, row of the app's picture at the top of the window]; `touch`: [second, which tap (, second of its end, tap at the end)].
// Words: [from, to, line, line, small line, colour].
export const CLIPS = {
  sun: {
    title: 'Hol süt a nap?', colour: '#f2a93b',
    hook: ['Hol süt', 'a nap?'],
    windows: [
      {take: 'sunday', from: ONE, run: t => [[B(1), t.tap[0]], [B(2, 0.6), t.last]], cam: [[0, 0, 600]], touch: [[B(1), 0, B(2, 0.6), 1]]},
      {take: 'suncard', from: TWO, who: [[0, 1.5, 'plum']], run: t => [[B(3) - 0.6, t.tap[0] - 18], [B(3), t.tap[0]], [B(3) + 2.4, t.last]], cam: [[0, 0, 420], [B(3) + 0.25, 0.7, 600]], touch: [[B(3), 0]]},
      {take: 'sunny', from: THREE, who: [[0, 1.5, 'plum']], run: t => [[B(4, 3) - 1, t.tap[0] - 30], [B(4, 3), t.tap[0]], [B(4, 3) + 3, t.tap[0] + 90]], cam: [[0, 0, 505], [B(4, 3) + 0.3, 0.8, 570]], touch: [[B(4, 3), 0]]},
    ],
    words: [
      [ONE + 0.4, TWO, 'Húzd végig', 'a napot.', 'Sárga: süt. Kék: árnyék. Becslés.'],
      [TWO + 0.45, B(3, 0.4), 'Koppints', 'egy pályára.', 'Piancavallo, december 26.'],
      [B(3, 0.4), THREE, 'Látod, mettől', 'meddig süt.', 'Az előrejelzéssel, becslés.', 'gold'],
      [THREE + 0.45, B(4, 3), 'Az út is', 'lehet napos.', ''],
      [B(4, 3) + 0.1, CLOSE, 'A napos csak egy', 'perccel hosszabb.', '≈95% napon ≈25% helyett, becslés.', 'gold'],
    ],
  },
  friends: {
    title: 'Merre van mindenki?', colour: '#1f6fe0',
    hook: ['Merre van', 'mindenki?'],
    windows: [
      {take: 'meet', from: ONE, run: t => [[B(1, 1) - 1, t.tap[0] - 30], [B(1, 1), t.tap[0]], [B(1, 1) + 0.8, t.tap[0] + 24], [B(1, 1) + 0.84, t.tap[0] + 25], [B(1, 1) + 1.8, t.tap[1] - 1]], cam: [[0, 0, 600], [B(1, 1) + 0.4, 0.8, 190]], touch: [[B(1, 1), 0]]},
      {take: 'meet', from: TWO, who: [[0, 1.5, 'sun'], [-265, 1.4, 'green']], run: t => [[B(2, 3) - 0.9, t.tap[2] - 27], [B(2, 3), t.tap[2]], [B(3, 2.2) - 0.4, t.tap[3] - 12], [B(3, 2.2), t.tap[3]], [B(3, 2.2) + 1, t.tap[3] + 30]], cam: [[0, 0, 600]], touch: [[B(2, 3), 2], [B(3, 2.2), 3]]},
      {take: 'meet', from: B(3, 3.4), who: [[0, 1.5, 'plum'], [-240, 1.4, 'sun'], [-480, 1.4, 'green']], run: t => [[THREE + 0.6, t.tap[4] - 28], [B(4, 2.4), t.tap[4] - 1]], cam: [[0, 0, 190], [B(4, 2.4), 0.9, 600]], touch: []},
    ],
    words: [
      [ONE + 0.4, B(1, 1.4), 'Egy link', 'és egy név.', 'A nevek itt kitaláltak.'],
      [B(1, 1.4), TWO, 'Máris látjátok', 'egymást.', 'Csak amíg nyitva van az app.'],
      [TWO + 0.45, B(2, 3.4), 'Hol', 'találkozzunk?', ''],
      [B(2, 3.4), B(3, 3.4), 'Ahová mindenki', 'hamar odaér.', 'Az app keres egy jó helyet.'],
      [B(3, 3.4) + 0.45, CLOSE, 'Mindenki látja,', 'mikor értek oda.', ''],
    ],
  },
  signal: {
    title: 'Eltűnt a térerő?', colour: '#1f6fe0',
    hook: ['Eltűnt', 'a térerő?'],
    windows: [
      {take: 'offline', from: ONE, run: t => [[B(0, 3.9) - 0.5, t.tap[0] - 15], [B(0, 3.9), t.tap[0]], [B(1, 0.8), t.tap[1]], [B(1, 1.8), t.tap[2]], [B(2, 1), t.tap[2] + 60]], cam: [[0, 0, 590]], touch: [[B(0, 3.9), 0], [B(1, 0.8), 1], [B(1, 1.8), 2]]},
      {take: 'nosignal', from: TWO, who: [[0, 1.5, 'sun']], run: t => [[B(3) - 1.1, t.tap[0] - 33], [B(3), t.tap[0]], [B(3) + 2.4, t.last]], cam: [[0, 0, 190], [B(3) + 0.3, 0.8, 520]], touch: [[B(3), 0]]},
      {take: 'rideoff', from: THREE, who: [[0, 1.5, 'green']], run: t => [[B(4, 3) - 0.8, t.tap[0] - 24], [B(4, 3), t.tap[0]], [B(4, 3) + 1.2, t.tap[0] + 36], [B(4, 3) + 3, t.last]], cam: [[0, 0, 562], [B(4, 3) + 0.1, 0.8, 432]], touch: [[B(4, 3), 0]]},
    ],
    words: [
      [ONE + 0.4, TWO, 'Mentsd el', 'előre.', 'Kaprun például 22 MB.'],
      [TWO + 0.45, B(3, 0.4), 'Internet nélkül', 'is ott a térkép.', ''],
      [B(3, 0.4), THREE, 'És az is, milyen', 'meredek.', ''],
      [THREE + 0.45, CLOSE, 'Az útvonal', 'is megy.', 'Ezt internet nélkül vettük fel.'],
    ],
  },
  day: {
    title: 'Hiányzik egy pálya?', colour: '#1f6fe0',
    hook: ['Hiányzik', 'egy pálya?'],
    windows: [
      {take: 'gaps', from: ONE, run: t => [[ONE + 0.9, 18], [ONE + 1.8, 45], [TWO + 1.3, t.last]], cam: [[0, 0, 600]], touch: []},
      {take: 'add', from: TWO, who: [[0, 1.5, 'sun']], run: t => [[TWO + 1.2, 37], [B(5) - 2.4, t.tap[0] - 20], [B(5), t.tap[0]], [B(5) + 1.5, t.last]], cam: [[0, 0, 372], [B(5) + 0.25, 0.02, 30]], touch: [[B(5), 0]]},
    ],
    words: [
      [ONE + 0.4, TWO, 'Megnézheted,', 'mi hiányzik.', 'A Hochkaron például 8 pálya.'],
      [TWO + 0.45, B(3, 2), 'Töltsd fel', 'a síelésed.', 'GPX fájl és belépés kell hozzá.'],
      [B(3, 2), B(5, 0.3), 'Csak a síelés', 'kerül fel.', 'A lift és az út kimarad.'],
      [B(5, 0.3), CLOSE, 'Este már', 'a térképen van.', 'Az esti frissítéssel, név és dátum nélkül.'],
    ],
  },
}

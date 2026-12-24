// The four short clips: what is said, which take is shown when, and what the camera does. Seconds are the clip's own.
// A bar of the music is 2.7 s (score.py); a clip is eleven bars and runs into itself. All four go into one post with the
// long film, so they have its shape, its look and its loudness, and each shows what the film has no time for.
export const L = 29.7
const B = (bar, beat = 0) => 0.45 + 2.7 * bar + 0.675 * beat
export const CLOSE = B(9, 3)
const ONE = B(0, 3)

// A window: `take` in video/footage; `run`: [second, picture of the take] with t.tap[i] and t.last known, even in between;
// `cam`: [second, seconds it takes, row of the app's picture at the top of the window]; `touch`: [second, which tap (, second of its end, tap at the end)].
// Words: [from, to, line, line, small line, colour]. `bars`: the bars of the film's music, in this order.
export const CLIPS = {
  sun: {
    title: 'Hol süt a nap?', topic: 'Napsütés', colour: '#f2a93b',
    bars: [14, 15, 16, 17, 18, 19, 20, 21, 22, 49, 50],
    hook: ['Hol süt', 'a nap?'],
    windows: [
      {take: 'sundays', from: ONE, run: t => [[B(1, 1) - 0.6, t.tap[0] - 18], [B(1, 1), t.tap[0]], [B(1, 3.4) - 0.05, t.tap[1] - 1], [B(1, 3.4), t.tap[1]], [B(1, 3.4) + 1.6, t.last]], cam: [[0, 0, 600]], touch: [[B(1, 1), 0], [B(1, 3.4), 1]]},
      {take: 'sunday', from: B(2, 3), who: [[0, 1.5, 'plum']], run: t => [[B(3, 0.6), t.tap[0]], [B(4, 1.4), t.last]], cam: [[0, 0, 600]], touch: [[B(3, 0.6), 0, B(4, 1.4), 1]]},
      {take: 'suncard', from: B(4, 3), who: [[0, 1.5, 'sky']], run: t => [[B(5, 1) - 0.6, t.tap[0] - 18], [B(5, 1), t.tap[0]], [B(5, 1) + 2.4, t.last]], cam: [[0, 0, 420], [B(5, 1) + 0.25, 0.7, 600]], touch: [[B(5, 1), 0]]},
      {take: 'sunny', from: B(6, 2), who: [[0, 1.5, 'plum'], [-265, 1.4, 'sun']], run: t => [[B(7, 2) - 1, t.tap[0] - 30], [B(7, 2), t.tap[0]], [B(7, 2) + 3, t.tap[0] + 90]], cam: [[0, 0, 505], [B(7, 2) + 0.3, 0.8, 570]], touch: [[B(7, 2), 0]]},
    ],
    words: [
      [ONE + 0.4, B(1, 3.6), 'Felhős nap:', 'lapos fény.', 'Szürke. Ilyenkor alig látszanak a púpok.'],
      [B(1, 3.6), B(2, 3), 'Szombaton', 'viszont süt.', 'Előrejelzés mára és még két napra.', 'gold'],
      [B(2, 3) + 0.45, B(4, 3), 'Húzd végig', 'a napot.', 'Sárga: süt. Kék: árnyék. Becslés.'],
      [B(4, 3) + 0.45, B(5, 1.4), 'Koppints', 'egy pályára.', 'Piancavallo, december 26.'],
      [B(5, 1.4), B(6, 2), 'Látod, mettől', 'meddig süt.', 'Itt 8:10-től 14:40-ig, becslés.', 'gold'],
      [B(6, 2) + 0.45, B(7, 2.2), 'Az út is', 'lehet napos.', 'Egy kapcsoló az útvonaltervezőben.'],
      [B(7, 2.2), B(8, 2.2), 'Másik pálya,', 'ugyanoda.', 'Szürkén ott marad a gyorsabb út is.'],
      [B(8, 2.2), CLOSE, 'A napos csak egy', 'perccel hosszabb.', '≈95% napon ≈25% helyett, becslés.', 'gold'],
    ],
  },
  friends: {
    title: 'Merre van mindenki?', topic: 'Barátokkal', colour: '#1f6fe0',
    bars: [25, 26, 27, 28, 29, 30, 31, 42, 43, 44, 50],
    hook: ['Merre van', 'mindenki?'],
    windows: [
      {take: 'invite', from: ONE, run: t => [[B(1, 1.6) - 0.6, t.tap[0] - 18], [B(1, 1.6), t.tap[0]], [B(1, 1.6) + 0.8, t.tap[0] + 24], [B(2, 1) - 0.5, t.tap[1] - 15], [B(2, 1), t.tap[1]], [B(2, 1) + 1.3, t.last]], cam: [[0, 0, 600]], touch: [[B(1, 1.6), 0], [B(2, 1), 1]]},
      {take: 'meet', from: B(2, 3), who: [[0, 1.5, 'sun']], run: t => [[B(3, 2) - 1, t.tap[0] - 30], [B(3, 2), t.tap[0]], [B(3, 2) + 0.8, t.tap[0] + 24], [B(3, 2) + 0.84, t.tap[0] + 25], [B(3, 2) + 1.8, t.tap[1] - 1]], cam: [[0, 0, 600], [B(3, 2) + 0.4, 0.8, 190]], touch: [[B(3, 2), 0]]},
      {take: 'meet', from: B(4, 3), who: [[0, 1.5, 'sun'], [-265, 1.4, 'green']], run: t => [[B(4, 3) + 0.5, t.tap[1]], [B(4, 3) + 1.4, t.tap[1] + 27], [B(5, 3), t.tap[2]], [B(7) - 0.4, t.tap[3] - 12], [B(7), t.tap[3]], [B(7) + 1, t.tap[3] + 30]], cam: [[0, 0, 600]], touch: [[B(5, 3), 2], [B(7), 3]]},
      {take: 'meet', from: B(7, 1.2), who: [[0, 1.5, 'plum'], [-240, 1.4, 'sun'], [-480, 1.4, 'green']], run: t => [[B(7, 1.2) + 0.7, t.tap[4] - 28], [B(7, 3.6), t.tap[4] - 1], [B(7, 3.6) + 0.04, t.tap[5] - 30], [B(8, 2.4), t.tap[5]], [B(8, 2.4) + 2.6, t.last]], cam: [[0, 0, 190], [B(7, 3.2), 0.9, 600]], touch: [[B(8, 2.4), 5]]},
    ],
    words: [
      [ONE + 0.4, B(1, 1.8), 'Írj be', 'egy nevet.', 'Fiók nem kell. A nevek itt kitaláltak.'],
      [B(1, 1.8), B(2, 3), 'Küldd el', 'a linket.', 'A többieknek ennyi elég.'],
      [B(2, 3) + 0.45, B(3, 2.2), 'Ők is beírnak', 'egy nevet.', 'És csatlakoznak.'],
      [B(3, 2.2), B(4, 3), 'Máris látjátok', 'egymást.', 'Csak amíg nyitva van az app.'],
      [B(4, 3) + 0.45, B(5, 3.2), 'Hol', 'találkozzunk?', 'Egy gomb, és az app keres egy jó helyet.'],
      [B(5, 3.2), B(7, 1.2), 'Ahová mindenki', 'hamar odaér.', 'Mindenkinél ott van, hány perc.'],
      [B(7, 1.2) + 0.45, B(8, 2.6), 'Mindenki látja,', 'mikor értek oda.', ''],
      [B(8, 2.6), CLOSE, 'És az app', 'oda is vezet.', 'Merre, milyen meredek, és mennyi még.'],
    ],
  },
  signal: {
    title: 'Eltűnt a térerő?', topic: 'Térerő nélkül', colour: '#1f6fe0',
    bars: [22, 23, 24, 25, 26, 28, 29, 30, 42, 43, 50],
    hook: ['Eltűnt', 'a térerő?'],
    windows: [
      {take: 'offline', from: ONE, run: t => [[B(1, 1) - 0.5, t.tap[0] - 15], [B(1, 1), t.tap[0]], [B(1, 3), t.tap[1]], [B(2, 1), t.tap[2]], [B(2, 1) + 2, t.tap[2] + 60]], cam: [[0, 0, 590]], touch: [[B(1, 1), 0], [B(1, 3), 1], [B(2, 1), 2]]},
      {take: 'nosignal', from: B(3, 1), who: [[0, 1.5, 'sun']], run: t => [[B(4, 2) - 1.1, t.tap[0] - 33], [B(4, 2), t.tap[0]], [B(4, 2) + 2.4, t.last]], cam: [[0, 0, 190], [B(4, 2) + 0.3, 0.8, 520]], touch: [[B(4, 2), 0]]},
      {take: 'rideoff', from: B(6), who: [[0, 1.5, 'green']], run: t => [[B(6, 3) - 0.9, t.tap[0] - 27], [B(6, 3), t.tap[0]], [B(6, 3) + 1.6, t.tap[0] + 48], [B(8, 1) - 0.8, t.tap[1] - 24], [B(8, 1), t.tap[1]], [B(8, 1) + 1.3, t.tap[1] + 41], [B(8, 1) + 1.34, t.tap[1] + 43], [B(8, 1) + 4.9, t.last]], cam: [[0, 0, 200], [B(7, 2.4), 0.8, 562], [B(8, 1) + 0.55, 0.8, 432]], touch: [[B(6, 3), 0], [B(8, 1), 1]]},
    ],
    words: [
      [ONE + 0.4, B(2, 1.2), 'Indulás előtt', 'mentsd el.', 'Menü, Offline térképek.'],
      [B(2, 1.2), B(3, 1), 'Kaprun csak', '22 MB.', 'Egy egész síterep a telefonodon.'],
      [B(3, 1) + 0.45, B(4, 2.2), 'Internet nélkül', 'is ott a térkép.', 'Fent látod: Offline, mentett térkép.'],
      [B(4, 2.2), B(6), 'Milyen meredek?', 'Azt is tudja.', 'Ugyanaz a kártya, mint internettel.'],
      [B(6) + 0.45, B(6, 3.2), 'Utat is', 'tervez.', ''],
      [B(6, 3.2), B(8, 1.2), 'Itt azt kérjük:', 'csak kéken.', 'Internet nélkül számolja ki.'],
      [B(8, 1.2), CLOSE, 'És vezet is,', 'ha elindítod.', 'A helyedet a GPS adja, nem az internet.'],
    ],
  },
  day: {
    title: 'Hiányzik egy pálya?', topic: 'A te napod', colour: '#1f6fe0',
    bars: [36, 37, 38, 39, 40, 41, 42, 43, 44, 49, 51],
    hook: ['Hiányzik', 'egy pálya?'],
    windows: [
      {take: 'gaps', from: ONE, run: t => [[ONE + 1.4, 18], [ONE + 2.3, 45], [B(2, 3) + 1.3, t.last]], cam: [[0, 0, 600]], touch: []},
      {take: 'addmore', from: B(2, 3), who: [[0, 1.5, 'sun']], run: t => [[B(3, 1.6) - 0.6, 0], [B(3, 1.6), t.tap[0]], [B(3, 1.6) + 0.5, t.tap[0] + 15]], cam: [[0, 0, 0]], touch: [[B(3, 1.6), 0]]},
      {take: 'add', from: B(4), who: [[0, 1.5, 'green']], run: t => [[B(4) + 1, 37], [B(5, 3), t.tap[0] - 5]], cam: [[0, 0, 372]], touch: []},
      {take: 'addmore', from: B(5, 3), who: [[0, 1.5, 'sun']], run: t => [[B(5, 3) + 0.9, t.tap[0] + 20], [B(5, 3) + 1.4, t.tap[0] + 54], [B(5, 3) + 3.2, t.tap[0] + 100], [B(5, 3) + 4.2, t.last]], cam: [[0, 0, 840]], touch: []},
      {take: 'add', from: B(7, 2), who: [[0, 1.5, 'green']], run: t => [[B(8, 1.4) - 1, t.tap[0] - 30], [B(8, 1.4), t.tap[0]], [B(8, 1.4) + 1.5, t.last]], cam: [[0, 0, 372], [B(8, 1.4) + 0.25, 0.02, 30]], touch: [[B(8, 1.4), 0]]},
    ],
    words: [
      [ONE + 0.4, B(2, 3), 'Megnézheted,', 'mi hiányzik.', 'A Hochkaron például 8 pálya.'],
      [B(2, 3) + 0.45, B(4), 'Válaszd ki', 'a GPX-fájlt.', 'Abból az appból, amelyik felvette.'],
      [B(4) + 0.45, B(5, 3), 'A telefonod', 'megnézi.', 'Semmi sem megy el, amíg nem teszed fel.'],
      [B(5, 3) + 0.45, B(7, 2), 'Csak a síelés', 'kerül fel.', 'A liftezés és a lapos rész kimarad.'],
      [B(7, 2) + 0.45, B(8, 1.6), 'Jó?', 'Tedd fel.', 'Belépés kell hozzá, név nem.'],
      [B(8, 1.6), CLOSE, 'Este már', 'a térképen van.', 'Név és dátum nélkül. Törölni is tudod.'],
    ],
  },
}

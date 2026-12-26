// The film's words and what the picture does under them. One line at a time, always on the card in the same place.
//   h: the line, \n breaks it. s: the smaller line under it. key: coloured dots with a word each. tag: a small note.
//   take: [name, from, to] in the take's own seconds; it starts `go` seconds after the card, so that the line is read first.
// A beat lasts at least as long as its words need: SETTLE + one second for every CPS characters (build() below).
const SETTLE = 1.2, CPS = 14.5, SHORTEST = 4, REST = 0.5
const BLUE = '#1f6fd0', RED = '#d7262b', BLACK = '#141414'
const SCRIPT = [
  {h: 'Hova mész síelni?', s: 'Írd be a síterepet vagy a közeli várost.', take: ['search', 0, 3.9], go: 1.6},
  {h: 'A szín a mért meredekség,\nnem a tábla színe.', s: 'Síelők GPS-nyomvonalaiból számoljuk.', take: ['search', 3.9, 10], go: 0},
  {h: 'Mennyire meredek?', key: [[BLUE, 'Kék: legfeljebb 25%'], [RED, 'Piros: 25 és 40% között'], [BLACK, 'Fekete: 40% felett']], take: ['search', 10, 10]},
  {h: 'Ezt a pályát kéknek jelölik.', s: 'De nézd meg ezt a 160 méteres szakaszt!', take: ['section', 0, 3.65], go: 1.2},
  {h: 'Itt átlagosan 34%,\nvagyis piros meredekségű.', s: '100 méter előre, 34 méter lefelé.', take: ['section', 3.65, 5.7], go: 0},
  {h: 'Hol süt a nap délelőtt?', key: [['#f5a524', 'Narancs: ott napos'], ['#2f5fa8', 'Kék: ott árnyékos']], take: ['sun', 0, 6.2], go: 2.6},
  {h: 'Kezdővel mész?\nKérj végig kék utat!', s: '3 perccel hosszabb, de legfeljebb 22%-os.', take: ['route', 0, 3], go: 2.8},
  {h: 'Jelölj ki találkozót\na barátaidnak!', s: 'Csak az látszik, aki megosztja a helyét.', tag: 'Kitalált nevek és helyek', take: ['friends', 0, 99], go: 1.8},
  {h: 'Mentsd el indulás előtt,\nés térerő nélkül is megy.', take: ['offline', 0, 99], go: 1.8},
  {h: 'Itt 8 pályáról még nincs\nGPS-nyomvonal.', s: 'A szaggatott színes vonal csak becslés.', take: ['missing', 0, 5], go: 1},
  {h: 'Rögzíted a síelésedet\ntelefonnal vagy órával?', s: 'Add hozzá te is a térképhez!', take: ['missing', 5, 5]},
  {h: '1. Töltsd le a napodat\nGPX-fájlként.', s: 'Abból az appból, amelyik rögzítette.', take: ['file', 0, 0]},
  {h: '2. Válaszd ki a fájlt\na siterkep.hu-n!', s: 'Lent az Új nap gombbal indulj.', take: ['pick', 0, 0.3], go: 3},
  {h: '3. Nézd meg, és tedd fel!', s: 'A feltöltéshez be kell lépned.', take: ['add', 0, 4.96], go: 0.6},
  {h: 'Az esti frissítéssel\nkerül a térképre.', s: 'A lesiklásaidat bárki láthatja, a nevedet nem.', take: ['sent', 6.4, 6.4]},
  {h: 'A síterepeid, egy helyen.', s: 'Ezt az összesítést csak te látod.', take: ['areas', 0, 6], go: 0.2},
  {end: true, h: 'siterkep.hu', s: 'Add hozzá a te síelős napodat!', small: ['A meredekség és a napsütés becslés:', 'mindig a helyszíni tábla számít.'], credit: 'Térkép: © OpenStreetMap közreműködők · Időjárás: Open-Meteo.com<br>Zongora: Alexander Holm, CC BY 3.0', take: ['end', 0, 6], go: 0, atLeast: 8},
]
/** These pictures come from another take. */
const FILMED = {file: 'missing', sent: 'add'}
/** These pages have what matters at the top, where our card is: they stand lower. */
const DOWN = {pick: 610, sent: 610}
/** Puts the beats one after another. takes: {name: {frames, fps, marks}}. */
function build(takes) {
  let t = 0
  return SCRIPT.map((b, i) => {
    const T = takes[FILMED[b.take[0]] ?? b.take[0]] ?? {frames: 1, fps: 30, marks: {}}, last = (T.frames - 1) / T.fps
    const sec = v => typeof v === 'string' ? T.marks[v] : Math.min(v, last)
    const from = sec(b.take[1]), to = sec(b.take[2]), go = b.go ?? 0
    const words = [b.h, b.s, ...(b.key ?? []).map(k => k[1]), ...(b.small ?? [])].filter(Boolean).join(' ')
    const read = Math.max(SHORTEST, SETTLE + words.length / CPS)
    const fresh = i === 0 || SCRIPT[i - 1].take[0] !== b.take[0]
    const len = Math.max(read, go + (to - from) + (to > from ? REST : 0), b.atLeast ?? 0) + (fresh && i ? 0.5 : 0)
    const beat = {...b, i, at: t, len, read, chars: words.length, name: b.take[0], from, to, go: go + (fresh && i ? 0.5 : 0), fresh, fps: T.fps, last}
    t += len
    return beat
  })
}
if (typeof module !== 'undefined') module.exports = {SCRIPT, build, SETTLE, CPS, SHORTEST}

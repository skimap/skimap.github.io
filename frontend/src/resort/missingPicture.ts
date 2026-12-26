// The picture of the runs that nobody has recorded yet at a ski area: the map with the places, how many are known and
// which are missing. It is made on the phone, holds nothing about a person, and goes only where the person sends it.
import {fitText, PICTURE} from '../day/areasPicture'
import {shortName} from '../day/myAreas'
import {countKey, format, STRINGS, type Lang} from '../i18n'
import {runTitle} from '../map/runTitle'
import {GRADE_COLORS} from '../map/segments'
import {knownRuns, resortUrl, type Grade, type Resort} from './resorts'

/** The map's part of the picture. */
export const MAP_PART = {w: 1080, h: 640}
const MAX_NAMES = 10
/** The light theme's colours (index.css): the picture looks the same whatever the phone's theme is. */
const INK = '#141a26', INK_2 = '#4a5263', ACCENT = '#1d73d8', PAPER = '#ffffff', LINE = '#dfe4ec', NONE = '#7b8494'
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

export interface MissingTexts {
    area: string; title: string; have: string; ask: string; site: string; credits: string;
    /** `signed` undefined: not a run but how many more there are. */
    names: {text: string; signed: Grade | null | undefined}[];
}

export function missingTexts(resort: Resort, lang: Lang): MissingTexts {
    const t = STRINGS[lang], missing = resort.missing ?? [], n = missing.length
    const kept = n > MAX_NAMES ? MAX_NAMES - 1 : n
    return {
        area: shortName(resort.name),
        title: format(t[countKey(n, 'resort.missingOne', 'resort.missing')], {n}),
        have: format(t[countKey(resort.recordings, 'resort.haveOne', 'resort.have')], {marked: resort.marked, n: knownRuns(resort), rec: resort.recordings}),
        ask: t['resort.ask'],
        site: resortUrl('siterkep.hu/', resort),
        credits: `${t['areas.map']}: Protomaps · © OpenStreetMap · OpenSkiData · Copernicus DEM © DLR, Airbus`,
        names: [...missing.slice(0, kept).map(m => ({text: runTitle(m.name, k => t[k]), signed: m.signed})),
            ...(kept < n ? [{text: format(t['areas.more'], {n: n - kept}), signed: undefined}] : [])],
    }
}

/** The page's box is 500 m wider than the middles of its sections (tools/resorts.py); a picture needs less around them. */
const LESS_M = 300, M_PER_DEG = 111_320

/** The area with its missing runs: west, south, east, north. */
export function pictureBox({box: [w, s, e, n], missing = []}: Resort): Resort['box'] {
    const dy = LESS_M / M_PER_DEG, dx = dy / Math.cos((s + n) / 2 * Math.PI / 180)
    const xs = missing.map(m => m.c[0]), ys = missing.map(m => m.c[1])
    return [Math.min(w + dx, ...xs), Math.min(s + dy, ...ys), Math.max(e - dx, ...xs), Math.max(n - dy, ...ys)]
}

const colour = (g: Grade | null | undefined) => g === null || g === undefined ? NONE : GRADE_COLORS[g]

/** The size at which a text that is `width` wide at `px` fits in `room`. */
export const sizeFor = (width: number, room: number, px: number): number => width <= room ? px : Math.floor(px * room / width)

/** `dots`: where the missing runs lie on `map`, in the picture's px. */
export function drawMissing(map: HTMLCanvasElement, dots: {x: number; y: number; signed: Grade | null}[], resort: Resort, lang: Lang): Promise<Blob | null> {
    const x = missingTexts(resort, lang), canvas = document.createElement('canvas')
    canvas.width = PICTURE.w; canvas.height = PICTURE.h
    const c = canvas.getContext('2d')
    if (!c) return Promise.resolve(null)
    const PAD = 56, wide = PICTURE.w - 2 * PAD
    const font = (px: number, weight = 600) => { c.font = `${weight} ${px}px ${FONT}` }
    const say = (text: string, px: number, weight: number, fill: string, left: number, y: number, room = wide) => {
        font(px, weight); c.fillStyle = fill; c.fillText(fitText(c, text, room), left, y)
    }
    /** The same, but smaller where there is no room, instead of cut. */
    const whole = (text: string, px: number, weight: number, fill: string, y: number) => {
        font(px, weight); say(text, sizeFor(c.measureText(text).width, wide, px), weight, fill, PAD, y)
    }
    c.fillStyle = PAPER
    c.fillRect(0, 0, PICTURE.w, PICTURE.h)
    c.drawImage(map, 0, 0, MAP_PART.w, MAP_PART.h)
    const fade = c.createLinearGradient(0, MAP_PART.h - 110, 0, MAP_PART.h)
    fade.addColorStop(0, 'rgba(255,255,255,0)'); fade.addColorStop(1, PAPER)
    c.fillStyle = fade
    c.fillRect(0, MAP_PART.h - 110, MAP_PART.w, 110)

    // a hollow ring with a question mark where each missing run is; many of them are small, to leave the map visible
    const many = dots.length > 25
    c.textAlign = 'center'; c.textBaseline = 'middle'
    for (const d of dots) {
        c.beginPath(); c.arc(d.x, d.y, many ? 10 : 19, 0, 2 * Math.PI)
        c.fillStyle = PAPER; c.fill()
        c.lineWidth = 5; c.strokeStyle = colour(d.signed); c.stroke()
        if (!many) { font(26, 800); c.fillStyle = colour(d.signed); c.fillText('?', d.x, d.y + 1) }
    }
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'

    whole(x.area, 42, 700, ACCENT, 694)
    say(x.title, 78, 800, INK, PAD, 776)

    // one mark for every marked run: full where it is known, hollow where it is not
    const known = [...resort.runs.map(r => r.signed), ...resort.beside ?? []], missing = (resort.missing ?? []).map(m => m.signed)
    const order = (g: Grade | null) => g ?? 3
    const marks = [...known.sort((a, b) => order(a) - order(b)).map(g => ({g, full: true})), ...missing.map(g => ({g, full: false}))]
    const step = wide / marks.length, gap = Math.min(8, step * 0.3), bar = step - gap
    marks.forEach(({g, full}, i) => {
        const left = PAD + i * step, thick = bar > 14
        c.beginPath()
        if (full) { c.roundRect(left, 812, bar, 40, Math.min(8, bar / 2)); c.fillStyle = colour(g); c.fill() }
        else if (thick) { c.roundRect(left + 1.5, 813.5, bar - 3, 37, 7); c.lineWidth = 3; c.strokeStyle = colour(g); c.stroke() }
        else { c.roundRect(left, 812, bar, 40, bar / 2); c.fillStyle = LINE; c.fill() }
    })
    say(x.have, 31, 500, INK_2, PAD, 902)
    c.fillStyle = LINE
    c.fillRect(PAD, 930, wide, 2)

    // up to five stand below each other, and bigger
    const rows = MAX_NAMES / 2, few = x.names.length <= rows, col = few ? wide : wide / 2, size = few ? 36 : 30
    x.names.forEach(({text, signed}, i) => {
        const left = PAD + Math.floor(i / rows) * col, y = 984 + (i % rows) * 48
        if (signed === undefined) { say(text, size, 600, INK_2, left, y, col - 24); return }
        c.beginPath(); c.arc(left + 13, y - 11, 11, 0, 2 * Math.PI)
        c.lineWidth = 4; c.strokeStyle = colour(signed); c.stroke()
        say(text, size, 600, INK, left + 40, y, col - 64)
    })

    say(x.ask, 36, 700, INK, PAD, 1250)
    whole(x.site, 34, 800, ACCENT, 1298)
    say(x.credits, 17, 400, INK_2, PAD, 1330)
    return new Promise(done => canvas.toBlob(done, 'image/png'))
}

// The minutes of the ways that are not chosen, on their lines: a tap chooses the way, as a tap on its line does.
import maplibregl from 'maplibre-gl'
import type {RouteOk} from '../route/follow'

type LonLat = [number, number]

const STEP_M = 30, APART_M = 60
const M_PER_DEG = 6371008.8 * Math.PI / 180

const metres = (a: LonLat, b: LonLat) =>
    Math.hypot((b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * Math.PI / 180), b[1] - a[1]) * M_PER_DEG

/** The way as points at most 30 m apart. */
function points(r: RouteOk): LonLat[] {
    const out: LonLat[] = []
    for (const {coords} of r.steps) for (let i = 0; i < coords.length; i++) {
        const b = coords[i], a = i > 0 ? coords[i - 1] : b, n = Math.max(1, Math.ceil(metres(a, b) / STEP_M))
        for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
    }
    return out
}

/** Marks closer than this share of the way's size would lie on each other. */
const NEAR_SHARE = 0.2

/** Where a way is on its own the longest: the middle of that stretch, away from the other ways. `taken`: the marks that are
 *  there already. When one is near, another spot on a stretch of its own is taken, the farthest from them if all are near. */
export function markPlace(way: RouteOk, others: RouteOk[], marks: LonLat[] = []): LonLat | null {
    const mine = points(way)
    if (!mine.length) return null
    const kLat = APART_M / M_PER_DEG, kLon = kLat / Math.max(0.01, Math.cos(mine[0][1] * Math.PI / 180))
    const cell = ([x, y]: LonLat) => [Math.floor(x / kLon), Math.floor(y / kLat)]
    const taken = new Set(others.flatMap(o => points(o)).map(p => cell(p).join()))
    const alone = (p: LonLat) => {
        const [x, y] = cell(p)
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (taken.has(`${x + i},${y + j}`)) return false
        return true
    }
    const runs: [number, number][] = []
    mine.forEach((p, i) => {
        const last = runs[runs.length - 1]
        if (!alone(p)) return
        if (last && last[1] === i - 1) last[1] = i
        else runs.push([i, i])
    })
    if (!runs.length) runs.push([0, mine.length - 1])
    runs.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))
    const spots = [1 / 2, 1 / 4, 3 / 4].flatMap(f => runs.map(([a, b]) => mine[Math.round(a + (b - a) * f)]))
    const lons = mine.map(p => p[0]), lats = mine.map(p => p[1])
    const size = metres([Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)])
    const gap = (p: LonLat) => Math.min(Infinity, ...marks.map(m => metres(m, p)))
    return spots.find(p => gap(p) >= size * NEAR_SHARE) ?? spots.reduce((a, b) => gap(b) > gap(a) ? b : a)
}

/** Puts the marks on the map; returns what takes them off. The boxes in the sheet say the same to a screen reader. */
export function showWayMarks(map: maplibregl.Map, marks: {at: LonLat; text: string; onTap: () => void}[]): () => void {
    const all = marks.map(m => {
        const el = document.createElement('div')
        el.className = 'way-mark'
        el.setAttribute('aria-hidden', 'true')
        el.dataset.testid = 'way-mark'
        const text = document.createElement('span')
        text.textContent = m.text
        el.append(text)
        el.addEventListener('click', e => { e.stopPropagation(); m.onTap() })
        return new maplibregl.Marker({element: el}).setLngLat(m.at).addTo(map)
    })
    return () => all.forEach(m => m.remove())
}

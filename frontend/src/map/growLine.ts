// A line that draws itself on the map, from its first point to its last: a ski day, a planned route. It grows on a
// canvas over the map, drawn in the same frame as the map, so it stays in place while the map moves; giving MapLibre a
// longer line for every frame would stutter. At the end the map's own layers take over.
import type maplibregl from 'maplibre-gl'
import {reducedMotion} from '../ui/motion'
import {FADE_MS} from '../ui/spring'

export type LonLat = [number, number]
export interface GrowLine {
    coords: LonLat[]
    color: string
    /** In px, as the map's own layer draws it. */
    dash?: number[]
    round?: boolean
}
export interface GrowOptions {
    lines: GrowLine[]
    /** Drawn before, and fading out while the new line grows, or alone when there is none. */
    before?: GrowLine[]
    /** px, of the line and of the white band under it */
    width: number
    casing: number
    ms: number
    /** Points whose markers stay on top (the route's A and B). */
    markers?: LonLat[]
    /** The map has the real line, and may show it. */
    ready?: () => boolean
    /** The whole line is drawn: show the real one. Called once, unless it was stopped before. */
    done: () => void
    /** Everything of it is gone. */
    over?: () => void
}

const CASING_COLOR = '#ffffff'
/** The radius of a marker with its white ring, in px (map/routeLayer.ts). */
const MARKER_R = 14
/** The real line looks the same, so it takes over quickly. */
const TAKE_MS = 200
/** The real line is waited for this long at most. */
const WAIT_MS = 2000
/** Points closer together than this on the screen, in px, are left out. */
const NEAR_PX = 0.75

/** Lines can grow here: there is a page, and the person did not ask for less motion. */
export const canGrow = (): boolean => typeof document !== 'undefined' && !reducedMotion()

/** Slow at both ends. */
export function ease(t: number): number {
    const x = Math.min(1, Math.max(0, t))
    return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2
}

const mercator = ([lon, lat]: LonLat): [number, number] =>
    [(lon + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI)]

interface Piece { line: GrowLine; x: Float64Array; y: Float64Array; /** the length up to each point, over all pieces */ at: Float64Array }
export interface Measured { pieces: Piece[]; total: number }

/** The lines in the map's flat coordinates, with their lengths. */
export function measure(lines: GrowLine[]): Measured {
    let total = 0
    const pieces: Piece[] = []
    for (const line of lines) {
        const n = line.coords.length
        if (n < 2) continue
        const x = new Float64Array(n), y = new Float64Array(n), at = new Float64Array(n)
        for (let i = 0; i < n; i++) {
            [x[i], y[i]] = mercator(line.coords[i])
            if (i > 0) total += Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1])
            at[i] = total
        }
        pieces.push({line, x, y, at})
    }
    return {pieces, total}
}

/** Goes along the first `share` (0 to 1) of the lines: `start` for each piece begun, `to` for each of its points, the
 *  last one between two points where the line ends. */
export function walk(m: Measured, share: number, start: (line: GrowLine, x: number, y: number) => void, to: (x: number, y: number) => void): void {
    const end = share >= 1 ? Infinity : m.total * share
    for (const {line, x, y, at} of m.pieces) {
        if (at[0] >= end) return
        start(line, x[0], y[0])
        for (let i = 1; i < x.length; i++) {
            if (at[i] <= end) { to(x[i], y[i]); continue }
            const k = (end - at[i - 1]) / (at[i] - at[i - 1])
            to(x[i - 1] + (x[i] - x[i - 1]) * k, y[i - 1] + (y[i] - y[i - 1]) * k)
            return
        }
    }
}

/** From the map's flat coordinates to the screen. The map is never tilted, so three points tell it all. */
function screenOf(map: maplibregl.Map, near: LonLat): (x: number, y: number) => [number, number] {
    const D = 0.01
    const o = map.project(near), e = map.project([near[0] + D, near[1]]), s = map.project([near[0], near[1] - D])
    const [ox, oy] = mercator(near), [ex] = mercator([near[0] + D, near[1]]), sy = mercator([near[0], near[1] - D])[1]
    const ax = (e.x - o.x) / (ex - ox), ay = (e.y - o.y) / (ex - ox), bx = (s.x - o.x) / (sy - oy), by = (s.y - o.y) / (sy - oy)
    return (x, y) => [o.x + (x - ox) * ax + (y - oy) * bx, o.y + (x - ox) * ay + (y - oy) * by]
}

function paint(ctx: CanvasRenderingContext2D, m: Measured, share: number, screen: (x: number, y: number) => [number, number], o: Pick<GrowOptions, 'width' | 'casing'>) {
    ctx.lineJoin = 'round'
    for (const casing of [true, false]) {
        let line: GrowLine | null = null, px = 0, py = 0, lx = 0, ly = 0
        const end = () => {
            if (!line) return
            if (px !== lx || py !== ly) ctx.lineTo(px, py) // a point left out because it was near
            ctx.lineCap = casing || line.round ? 'round' : 'butt'
            ctx.lineWidth = casing ? o.casing : o.width
            ctx.strokeStyle = casing ? CASING_COLOR : line.color
            ctx.setLineDash(casing ? [] : line.dash ?? [])
            ctx.stroke()
        }
        walk(m, share, (l, x, y) => {
            end()
            line = l;
            [px, py] = [lx, ly] = screen(x, y)
            ctx.beginPath()
            ctx.moveTo(px, py)
        }, (x, y) => {
            [px, py] = screen(x, y)
            if (Math.abs(px - lx) + Math.abs(py - ly) < NEAR_PX) return
            ctx.lineTo(px, py);
            [lx, ly] = [px, py]
        })
        end()
    }
}

/** Draws the lines growing over the map. Returns what stops it at once (the caller then shows the real line, or none). */
export function growLines(map: maplibregl.Map, o: GrowOptions): () => void {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const m = measure(o.lines), old = measure(o.before ?? [])
    const near = (m.pieces[0] ?? old.pieces[0])?.line.coords[0]
    if (!ctx || !near) { o.done(); o.over?.(); return () => {} }
    const gl = map.getCanvas()
    canvas.setAttribute('aria-hidden', 'true')
    Object.assign(canvas.style, {position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none'})
    gl.after(canvas)

    const began = performance.now()
    let drawn: number | null = null // when the whole line was drawn
    let fading: number | null = null // when the real line took over
    const stop = () => { map.off('render', frame); canvas.remove() }
    function frame() {
        const now = performance.now()
        if (canvas.width !== gl.width || canvas.height !== gl.height) { canvas.width = gl.width; canvas.height = gl.height }
        const scale = gl.width / (gl.clientWidth || gl.width)
        ctx!.setTransform(1, 0, 0, 1, 0, 0)
        ctx!.clearRect(0, 0, canvas.width, canvas.height)
        ctx!.setTransform(scale, 0, 0, scale, 0, 0)
        const screen = screenOf(map, near)
        const left = 1 - (now - began) / FADE_MS
        if (left > 0 && old.pieces.length) {
            ctx!.globalAlpha = left
            paint(ctx!, old, 1, screen, o)
            ctx!.globalAlpha = 1
        }
        const t = (now - began) / o.ms
        paint(ctx!, m, ease(t), screen, o)
        if (o.markers?.length) {
            ctx!.globalCompositeOperation = 'destination-out'
            for (const at of o.markers) {
                const [x, y] = screen(...mercator(at))
                ctx!.beginPath()
                ctx!.arc(x, y, MARKER_R, 0, 2 * Math.PI)
                ctx!.fill()
            }
            ctx!.globalCompositeOperation = 'source-over'
        }
        if (t >= 1) {
            if (drawn === null) { drawn = now; o.done() }
            else if (fading === null && (!o.ready || o.ready() || now - drawn > WAIT_MS)) fading = now
            if (fading !== null) {
                const seen = 1 - (now - fading) / TAKE_MS
                if (seen <= 0) { stop(); o.over?.(); return }
                canvas.style.opacity = String(seen)
            }
        }
        map.triggerRepaint()
    }
    map.on('render', frame)
    map.triggerRepaint()
    return stop
}

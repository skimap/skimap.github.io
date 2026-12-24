import {afterEach, describe, expect, it, vi} from 'vitest'
import {canGrow, ease, growLines, measure, walk, type LonLat, type Measured} from './growLine'

const line = (coords: LonLat[], color = '#000') => ({coords, color})
// two pieces with a gap between them, the second twice as long
const TWO = [line([[12, 0], [12.01, 0]]), line([[12.1, 0], [12.11, 0], [12.12, 0]])]

afterEach(() => vi.unstubAllGlobals())

/** The pieces as walked, each a list of points. */
const cutLines = (m: Measured, share: number) => {
    const out: LonLat[][] = []
    walk(m, share, (_, x, y) => out.push([[x, y]]), (x, y) => out[out.length - 1].push([x, y]))
    return out
}

describe('walk', () => {
    const m = measure(TWO)
    const xs = (share: number) => cutLines(m, share).map(pts => pts.map(([x]) => +(x * 360 - 180).toFixed(4)))
    it('draws nothing at first and everything at the end', () => {
        expect(xs(0)).toEqual([])
        expect(xs(1)).toEqual([[12, 12.01], [12.1, 12.11, 12.12]])
    })
    it('ends between two points, and fills one piece before it starts the next', () => {
        expect(xs(1 / 6)).toEqual([[12, 12.005]])
        expect(xs(0.5)).toEqual([[12, 12.01], [12.1, 12.105]])
    })
    it('never goes back while it grows', () => {
        const length = (share: number) => cutLines(m, share).reduce((s, p) => s + p.length, 0)
        for (let i = 1; i <= 50; i++) expect(length(i / 50)).toBeGreaterThanOrEqual(length((i - 1) / 50))
    })
    it('leaves out empty pieces and pieces of one point', () => {
        expect(cutLines(measure([line([]), line([[12, 47]]), TWO[0]]), 1)).toHaveLength(1)
        expect(cutLines(measure([]), 1)).toEqual([])
    })
})

describe('ease', () => {
    it('starts and ends gently, and stays inside 0 and 1', () => {
        expect([ease(-1), ease(0), ease(0.5), ease(1), ease(2)]).toEqual([0, 0, 0.5, 1, 1])
        expect(ease(0.1)).toBeLessThan(0.05)
        expect(ease(0.9)).toBeGreaterThan(0.95)
    })
})

describe('growLines', () => {
    /** A map that renders when the test says so, and a canvas that writes down what is drawn on it. */
    const setup = (reduced = false) => {
        let clock = 1000
        const lines: number[] = []
        const ctx = {setTransform: vi.fn(), clearRect: vi.fn(), beginPath: () => lines.push(0), moveTo: vi.fn(), lineTo: () => { lines[lines.length - 1]++ },
            stroke: vi.fn(), setLineDash: vi.fn(), arc: vi.fn(), fill: vi.fn(), globalCompositeOperation: '', globalAlpha: 1}
        const canvas = {style: {} as Record<string, string>, width: 0, height: 0, getContext: () => ctx, remove: vi.fn(), setAttribute: vi.fn()}
        vi.stubGlobal('document', {createElement: () => canvas})
        vi.stubGlobal('window', {matchMedia: () => ({matches: reduced})})
        vi.stubGlobal('performance', {now: () => clock})
        const gl = {width: 720, height: 1280, clientWidth: 360, clientHeight: 640, after: vi.fn()}
        const handlers = new Set<() => void>()
        const map = {
            getCanvas: () => gl, on: (_: string, f: () => void) => { handlers.add(f) }, off: (_: string, f: () => void) => { handlers.delete(f) },
            triggerRepaint: vi.fn(), project: ([lon, lat]: LonLat) => ({x: (lon - 12) * 1000, y: (0.1 - lat) * 1000}),
        }
        const frame = (at: number) => { clock = 1000 + at; for (const f of [...handlers]) f() }
        return {map, canvas, ctx, gl, frame, handlers, lines}
    }
    it('lies over the map, asks for the next frame, and hands over at the end', () => {
        const s = setup(), done = vi.fn(), over = vi.fn()
        growLines(s.map as never, {lines: TWO, width: 4, casing: 8, ms: 1000, done, over})
        expect(s.gl.after).toHaveBeenCalledWith(s.canvas)
        expect(s.canvas.style.pointerEvents).toBe('none')
        s.frame(500)
        expect([s.canvas.width, s.canvas.height]).toEqual([720, 1280])
        expect(done).not.toHaveBeenCalled()
        s.map.triggerRepaint.mockClear()
        s.frame(1000)
        expect(done).toHaveBeenCalledTimes(1)
        expect(s.canvas.remove).not.toHaveBeenCalled() // it stays until the map has drawn the real line
        expect(s.map.triggerRepaint).toHaveBeenCalled()
        s.frame(1016)
        s.frame(1100)
        expect(Number(s.canvas.style.opacity)).toBeLessThan(1)
        s.frame(1400)
        expect(s.canvas.remove).toHaveBeenCalled()
        expect(over).toHaveBeenCalledTimes(1)
        expect(done).toHaveBeenCalledTimes(1)
        expect(s.handlers.size).toBe(0)
    })
    it('waits for the real line to be ready, but not for ever', () => {
        const s = setup()
        growLines(s.map as never, {lines: TWO, width: 4, casing: 8, ms: 1000, ready: () => false, done: vi.fn()})
        s.frame(1000); s.frame(1400)
        expect(s.canvas.remove).not.toHaveBeenCalled()
        s.frame(3100); s.frame(3400); s.frame(3700)
        expect(s.canvas.remove).toHaveBeenCalled()
    })
    it('stops at once when told, without handing over', () => {
        const s = setup(), done = vi.fn()
        const stop = growLines(s.map as never, {lines: TWO, width: 4, casing: 8, ms: 1000, done})
        stop()
        expect(s.canvas.remove).toHaveBeenCalled()
        s.frame(2000)
        expect(done).not.toHaveBeenCalled()
    })
    it('is not for people who asked for less motion', () => {
        setup(true)
        expect(canGrow()).toBe(false)
        vi.unstubAllGlobals()
        setup()
        expect(canGrow()).toBe(true)
    })
})

// @vitest-environment jsdom
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {melt} from './melt'

let frames: (() => void)[] = [], fades: {ms: number; el: Element; done: () => void}[] = [], now = 0, calm = false
const tick = (ms = 16) => { now += ms; const f = frames; frames = []; f.forEach(x => x()) }
function fakeMap(over = {}) {
    const box = document.body.appendChild(document.createElement('div')), gl = box.appendChild(document.createElement('canvas'))
    const on = new Map<string, () => void>()
    const m = {done: false, moving: false, on: (e: string, f: () => void) => on.set(e, f), off: (e: string) => on.delete(e), fire: (e: string) => on.get(e)?.(),
        getCanvas: () => gl, redraw: vi.fn(), isStyleLoaded: () => true, isMoving: () => m.moving, loaded: () => m.done, ...over}
    return m
}
const pictures = () => document.querySelectorAll('[data-melt]')
beforeEach(() => {
    frames = []; fades = []; now = 0; calm = false; document.body.innerHTML = ''
    vi.stubGlobal('matchMedia', () => ({matches: calm}))
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f))
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage: vi.fn()} as never)
    Element.prototype.animate = function (this: Element, _: unknown, o: unknown) {
        const a = {onfinish: null as (() => void) | null}
        fades.push({ms: (o as {duration: number}).duration, el: this, done: () => a.onfinish?.()})
        return a as unknown as Animation
    }
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); delete (Element.prototype as {animate?: unknown}).animate })

it('lays the last look over the map until the new one is drawn, and takes it off', () => {
    const m = fakeMap()
    melt(m as never)
    expect(m.redraw).toHaveBeenCalled()
    tick(); tick()
    expect([pictures().length, fades.length]).toEqual([1, 0])
    m.done = true
    tick()
    expect(fades.map(f => f.ms)).toEqual([350])
    fades[0].done()
    expect(pictures()).toHaveLength(0)
})
it('does not wait for a slow network, nor lie still over a map that moves', () => {
    melt(fakeMap() as never)
    tick(600)
    expect(fades).toHaveLength(1)
    const m = fakeMap()
    melt(m as never)
    m.fire('movestart')
    expect(fades[1].ms).toBeLessThan(200)
    tick(600)
    expect(fades).toHaveLength(2)
})
it('has one picture, also when the look changes twice', () => {
    const m = fakeMap()
    melt(m as never)
    melt(m as never)
    tick(600)
    expect([pictures().length, fades.length]).toEqual([1, 1])
})
it('does nothing with less motion, while the map moves or its style loads', () => {
    calm = true
    melt(fakeMap() as never)
    calm = false
    melt(fakeMap({isMoving: () => true}) as never)
    melt(fakeMap({isStyleLoaded: () => false}) as never)
    expect(pictures()).toHaveLength(0)
})

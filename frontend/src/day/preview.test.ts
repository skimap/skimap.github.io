import {afterEach, describe, expect, it, vi} from 'vitest'
import {CASING_LAYER, LAYER, partsGeoJSON, showPreview, SOURCE} from './preview'

const parts = [{points: [[47.2, 12.7, 2000, 0], [47.19, 12.71, 1900, 0]] as [number, number, number, number][], drop: 100, length: 800}]

function fakeMap() {
  const sources = new Set<string>(); const layers = new Set<string>()
  return {
    sources, layers,
    getSource: (id: string) => sources.has(id) ? {} : undefined, getLayer: (id: string) => layers.has(id) ? {} : undefined,
    addSource: vi.fn((id: string) => sources.add(id)), addLayer: vi.fn((l: {id: string}) => layers.add(l.id)),
    removeLayer: vi.fn((id: string) => layers.delete(id)), removeSource: vi.fn((id: string) => sources.delete(id)),
    on: vi.fn(), off: vi.fn(), fitBounds: vi.fn(), getBearing: () => 40,
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('day preview layer', () => {
  it('writes lon,lat lines', () => {
    expect(partsGeoJSON(parts).features[0].geometry.coordinates[0]).toEqual([12.7, 47.2])
  })
  it('adds the source and layer, fits the view, and removes everything again', () => {
    vi.stubGlobal('window', {innerHeight: 800})
    const m = fakeMap()
    const remove = showPreview(m as never, parts)
    expect(m.sources.has(SOURCE) && m.layers.has(LAYER)).toBe(true)
    expect(m.fitBounds).toHaveBeenCalled()
    expect((m.fitBounds.mock.calls[0] as unknown as [unknown, {bearing: number}])[1].bearing).toBe(40) // the turn is kept
    expect((m.addLayer.mock.calls[0][0] as unknown as {paint: Record<string, string>}).paint['line-color']).toMatch(/^#[0-9a-f]{6}$/i)
    remove()
    expect(m.sources.size + m.layers.size).toBe(0)
    expect(m.off).toHaveBeenCalled()
  })
})

describe('track casing', () => {
  it('draws a white casing under the line, and erases both', () => {
    vi.stubGlobal('window', {innerHeight: 800})
    const m = fakeMap()
    const remove = showPreview(m as never, parts)
    expect(m.layers.has(CASING_LAYER)).toBe(true)
    const calls = m.addLayer.mock.calls as unknown as [{id: string; paint: Record<string, unknown>}, string?][]
    const casing = calls.find(c => c[0].id === CASING_LAYER)!
    expect(casing[0].paint['line-color']).toBe('#ffffff')
    expect(casing[0].paint['line-width']).toBe(8)
    expect(calls.find(c => c[0].id === LAYER)![0].paint['line-width']).toBe(4)
    // the casing goes in first, so the line lies on it
    expect(calls.findIndex(c => c[0].id === CASING_LAYER)).toBeLessThan(calls.findIndex(c => c[0].id === LAYER))
    remove()
    expect(m.layers.size).toBe(0)
  })
  it('pads for a docked right panel', async () => {
    const {fitPadding} = await import('./preview')
    expect(fitPadding(true, 800, 420).right).toBe(420 + 16)
    expect(fitPadding(true, 800, 420).left).toBe(60)
    expect(fitPadding(true, 800)).toEqual(fitPadding(true, 800, 0))
    expect(fitPadding(false, 800, 420)).toEqual(fitPadding(false, 800)) // phones have no dock
  })
  it('fits into the free part when told the panel width', () => {
    vi.stubGlobal('window', {innerHeight: 800, matchMedia: () => ({matches: true})})
    const m = fakeMap()
    showPreview(m as never, parts, 420)
    expect((m.fitBounds.mock.calls[0] as unknown as [unknown, {padding: {right: number}}])[1].padding.right).toBe(436)
  })
})

describe('fitPadding', () => {
  it('phones keep half the screen free for the sheet; wide screens pad evenly', async () => {
    const {fitPadding} = await import('./preview')
    expect(fitPadding(false, 800)).toEqual({top: 90, left: 30, right: 30, bottom: 400})
    const w = fitPadding(true, 800)
    expect(w.bottom).toBeLessThan(100)
    expect(w.left).toBe(w.right)
    expect(w.bottom).toBe(w.left)
  })
})

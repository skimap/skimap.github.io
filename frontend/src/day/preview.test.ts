import {afterEach, describe, expect, it, vi} from 'vitest'
import {LAYER, partsGeoJSON, showPreview, SOURCE} from './preview'

const parts = [{points: [[47.2, 12.7, 2000, 0], [47.19, 12.71, 1900, 0]] as [number, number, number, number][], drop: 100, length: 800}]

function fakeMap() {
  const sources = new Set<string>(); const layers = new Set<string>()
  return {
    sources, layers,
    getSource: (id: string) => sources.has(id) ? {} : undefined, getLayer: (id: string) => layers.has(id) ? {} : undefined,
    addSource: vi.fn((id: string) => sources.add(id)), addLayer: vi.fn((l: {id: string}) => layers.add(l.id)),
    removeLayer: vi.fn((id: string) => layers.delete(id)), removeSource: vi.fn((id: string) => sources.delete(id)),
    on: vi.fn(), off: vi.fn(), fitBounds: vi.fn(),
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
    expect((m.addLayer.mock.calls[0][0] as unknown as {paint: Record<string, string>}).paint['line-color']).toMatch(/^#[0-9a-f]{6}$/i)
    remove()
    expect(m.sources.size + m.layers.size).toBe(0)
    expect(m.off).toHaveBeenCalled()
  })
})

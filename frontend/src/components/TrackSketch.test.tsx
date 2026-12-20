import {describe, expect, it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import TrackSketch, {sketchPoints} from './TrackSketch'

const html = (sketch: number[][]) => renderToStaticMarkup(<TrackSketch sketch={sketch} size={64}/>)

describe('TrackSketch', () => {
  it('48 points: one polyline, every coordinate a number inside the box', () => {
    const sketch = Array.from({length: 48}, (_, i) => [12.7 + i * 0.001, 47.2 - i * 0.002])
    const h = html(sketch)
    expect(h).toContain('<polyline')
    expect(h).not.toContain('NaN')
    for (const [x, y] of sketchPoints(sketch, 64)) {
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(64)
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(64)
    }
  })
  it('0 points: an empty box, no NaN', () => {
    const h = html([])
    expect(h).toContain('<svg')
    expect(h).not.toContain('<polyline')
    expect(h).not.toContain('NaN')
  })
  it('1 point: a dot in the middle, no NaN', () => {
    const h = html([[12.7, 47.2]])
    expect(h).not.toContain('NaN')
    expect(sketchPoints([[12.7, 47.2]], 64)).toEqual([[32, 32]])
  })
  it('identical points do not divide by zero', () => {
    expect(html([[12.7, 47.2], [12.7, 47.2]])).not.toContain('NaN')
  })
  it('longitude is scaled by cos(latitude): a degree of longitude at 60 N is half as wide as a degree of latitude', () => {
    const [a, b, c] = sketchPoints([[0, 60], [1, 60], [0, 61]], 100)
    expect(Math.abs(b[0] - a[0]) / Math.abs(c[1] - a[1])).toBeCloseTo(0.5, 1)
  })
  it('north is up', () => {
    const [south, north] = sketchPoints([[12, 47], [12, 47.1]], 64)
    expect(north[1]).toBeLessThan(south[1])
  })
  it('the stroke is a token class, never a raw colour', () => {
    const h = html([[0, 0], [1, 1]])
    expect(h).toContain('stroke-accent')
    expect(h).not.toMatch(/#[0-9a-f]{3,6}/i)
  })
})

import {expect, it} from 'vitest'
import {buildStyle} from '../map/style'
import type {Manifest} from '../map/manifest'
import {LIFT_COLOR, PISTE_LEGEND} from '../legend'
import {studioStyle} from './StudioMap'

const manifest = {version: 'v', tracks: 't', descents: 'd', glyphs: 'g', sprite: 's', built: 'b', segments: 'seg', basemap: 'b'} as Manifest
const FOCUS = ['studio-focus-outline', 'studio-focus-line']
it('puts the studio layers above every map layer, the focus outline then its line, then the scrub dot last', () => {
  const base = buildStyle(manifest, 'piste', 'en', null, null, null, [], [], false, undefined, [], true)
  const style = studioStyle(manifest, 'en', [])
  const ids = style.layers.map(l => l.id)
  expect(ids.slice(-8)).toEqual(['studio-preview', 'studio-hidden', 'studio-edited', 'studio-removed-outline', 'studio-removed', ...FOCUS, 'studio-scrub'])
  expect(ids.slice(0, -8)).toEqual(base.layers.map(l => l.id))
  expect(ids.indexOf('studio-preview')).toBeGreaterThan(ids.indexOf('highlight-piste'))
  for (const id of ['studio-preview', 'studio-hidden', 'studio-edited', 'studio-removed', 'studio-focus', 'studio-scrub']) expect(style.sources[id]).toBeTruthy()
  for (const l of style.layers.filter(l => FOCUS.includes(l.id))) expect((l as {source: string}).source).toBe('studio-focus')
})
type Line = {paint: Record<string, unknown>}
const focusLayer = (id: string) => studioStyle(manifest, 'en', []).layers.find(l => l.id === id) as unknown as Line
it('outlines the selected track in amber (red where removed) and keeps the line in its own colours', () => {
  const outline = focusLayer('studio-focus-outline').paint
  const colour = JSON.stringify(outline['line-color'])
  expect(colour).toContain('removed'); expect(colour).toContain('#b3261e'); expect(colour).toContain('#ffb000')
  expect(outline['line-width']).toBe(10)
  const line = focusLayer('studio-focus-line').paint
  expect(line['line-width']).toBe(4)
  const lc = JSON.stringify(line['line-color'])
  for (const c of [...PISTE_LEGEND.flatMap(g => g.items.map(i => i.color)), LIFT_COLOR]) expect(lc).toContain(c)
  expect(lc).toContain('"match"'); expect(lc).toContain('removed')
  expect(lc).not.toContain('#ffb000')
  expect(JSON.stringify(line['line-dasharray'])).toContain('8')
})
it('no paint property of the focus makes the line one solid colour', () => {
  const line = focusLayer('studio-focus-line').paint
  expect(typeof line['line-color']).not.toBe('string')
  expect(JSON.stringify(line['line-color'])).toContain('["get","c"]')
})

it('keeps the height lines, dividing lines and arrows, and the recorded lines behind a section', () => {
  const ids = studioStyle({...manifest, surface: 'sur'}, 'en', []).layers.map(l => l.id)
  for (const id of ['surface-contours', 'segment-breaks', 'segment-way']) expect(ids).toContain(id)
  expect(ids).not.toContain('segment-ground')
})

it('takes a section hidden since the build off the map at once, but leaves it clickable', () => {
  const style = studioStyle(manifest, 'en', [], {}, ['k-1'])
  const filter = (id: string) => (style.layers.find(l => l.id === id) as {filter?: unknown}).filter
  expect(JSON.stringify(filter('segment-way'))).toContain('k-1')
  expect(filter('segments-hit')).toBeUndefined()
})
import {within} from './StudioMap'
it('leaves a strip of the map to fit into, however much is covered', () => {
  const p = {top: 24, right: 24, left: 24, bottom: 400}
  expect(within(p, 390, 844)).toEqual(p)
  const small = within(p, 390, 400)
  expect(small.top + small.bottom).toBeCloseTo(320); expect(small.left).toBe(24)
})

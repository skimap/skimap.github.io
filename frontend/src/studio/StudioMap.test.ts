import {expect, it} from 'vitest'
import {buildStyle} from '../map/style'
import type {Manifest} from '../map/manifest'
import {studioStyle} from './StudioMap'

const manifest = {version: 'v', tracks: 't', descents: 'd', glyphs: 'g', sprite: 's', built: 'b', segments: 'seg', basemap: 'b'} as Manifest
it('puts the studio layers above every map layer, the focus last', () => {
  const base = buildStyle(manifest, 'piste', 'en', null, null, null, [])
  const style = studioStyle(manifest, 'en', [])
  const ids = style.layers.map(l => l.id)
  expect(ids.slice(-4)).toEqual(['studio-preview', 'studio-hidden', 'studio-edited', 'studio-focus'])
  expect(ids.slice(0, -4)).toEqual(base.layers.map(l => l.id))
  expect(ids.indexOf('studio-preview')).toBeGreaterThan(ids.indexOf('highlight-piste'))
  for (const id of ['studio-preview', 'studio-hidden', 'studio-edited', 'studio-focus']) expect(style.sources[id]).toBeTruthy()
})
it('paints the removed parts of the focus red and the kept part in the focus colour', () => {
  const focus = studioStyle(manifest, 'en', []).layers.find(l => l.id === 'studio-focus') as {paint: {'line-color': unknown}}
  const colour = JSON.stringify(focus.paint['line-color'])
  expect(colour).toContain('removed'); expect(colour).toContain('#b3261e'); expect(colour).toContain('#ffb000')
})

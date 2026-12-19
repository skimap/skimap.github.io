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

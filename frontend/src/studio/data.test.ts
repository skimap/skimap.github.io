import {expect, it} from 'vitest'
import type {Manifest} from '../map/manifest'
import {loadStudioData} from './data'

const m = (studio?: string) => ({version: 'v', tracks: 't', descents: 'd', glyphs: 'g', sprite: 's', built: 'b', studio}) as Manifest
it('is empty for an older manifest', async () => {
  expect(await loadStudioData(m())).toEqual({segments: {}, decisions: {}, exported: null})
})
it('reads studio.json', async () => {
  const f = (async () => new Response(JSON.stringify({segments: {a: {}}, decisions: {}, exported: 5}))) as unknown as typeof fetch
  expect((await loadStudioData(m('studio.json'), f)).exported).toBe(5)
})

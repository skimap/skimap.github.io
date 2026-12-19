import {expect, it, vi} from 'vitest'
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

import {loadPublishedStats} from './data'
it('loads the published segment stats, and is empty when there are none or the load fails', async () => {
  const mm = {...m(), segstats: 'v/1/segments.json'} as Manifest
  const ok = (async () => new Response(JSON.stringify({a: {avg: 3}}))) as unknown as typeof fetch
  expect(await loadPublishedStats(mm, ok)).toEqual({a: {avg: 3}})
  expect(await loadPublishedStats(m(), ok)).toEqual({})
  const bad = (async () => new Response('', {status: 500})) as unknown as typeof fetch
  const mb = {...m(), segstats: 'v/2/segments.json'} as Manifest
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(await loadPublishedStats(mb, bad)).toEqual({})
  log.mockRestore()
})

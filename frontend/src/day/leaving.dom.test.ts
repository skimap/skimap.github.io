// @vitest-environment jsdom
import {expect, it, vi} from 'vitest'
import type {BatchItem} from './batch'

const file = new File(['x'], 'a.gpx')
const ready = {key: 'a', name: 'a.gpx', file, status: 'ready', code: null, summary: null, parts: null, tries: 0} as BatchItem
const net = vi.hoisted(() => ({upload: vi.fn()}))
vi.mock('./client', async orig => ({...await orig<object>(), ...net}))
vi.mock('./batch', async orig => ({...await orig<object>(), checkFile: async () => ready}))
vi.mock('./auth', () => ({getToken: () => 't', setToken: () => {}}))

import {batchRun} from './batchRun'
import {hasOpenWork} from '../offline/openWork'

const asksBeforeLeaving = () => !window.dispatchEvent(new Event('beforeunload', {cancelable: true}))

it('asks before the page closes, and holds an app update back, only while files go out', async () => {
  let answer = (_: unknown) => {}
  net.upload.mockReturnValue(new Promise(r => { answer = r }))
  await batchRun.start([file], {}, 'me')
  expect(asksBeforeLeaving()).toBe(false)
  const sent = batchRun.resume('t')
  expect(net.upload).toHaveBeenCalledTimes(1)
  expect(asksBeforeLeaving()).toBe(true)
  expect(hasOpenWork()).toBe(true)
  answer({ok: true, data: {id: 'day-1', runs: 1}})
  await sent
  expect(batchRun.getSnapshot()?.items[0].status).toBe('added')
  expect(asksBeforeLeaving()).toBe(false)
  expect(hasOpenWork()).toBe(false)
})

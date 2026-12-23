import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {decide, emptyBin, studioBin, studioDecisions, studioLog, studioReports, studioResort, studioBatch, studioResorts, studioTrack, trackAction, undo, undoMap} from './api'

let calls: {url: string; init?: RequestInit}[] = []
beforeEach(() => {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({url, init})
    return new Response('{}', {status: 200})
  }))
})
afterEach(() => vi.unstubAllGlobals())

it('puts a resort name in the query, never the path', async () => {
  await studioResort('Kaprun - Kitzsteinhorn/Maiskogel', 't')
  expect(calls[0].url).toMatch(/\/day\/studio\/resort\?name=Kaprun%20-%20Kitzsteinhorn%2FMaiskogel$/)
  await studioResort(null, 't'); expect(calls[1].url).toMatch(/\/day\/studio\/resort\?unknown=1$/)
})

it('calls the studio routes with the token', async () => {
  await studioResorts('t'); await studioReports('t'); await studioTrack('a b', 't'); await studioBin('t')
  await studioDecisions('t'); await studioLog(null, 't'); await studioLog(7, 't')
  expect(calls.map(c => c.url.replace(/^.*\/day/, '/day'))).toEqual([
    '/day/studio/resorts', '/day/studio/reports', '/day/studio/track?id=a%20b', '/day/studio/bin',
    '/day/studio/decisions', '/day/studio/log', '/day/studio/log?before=7'])
  expect(new Headers(calls[0].init?.headers).get('Authorization')).toBe('Bearer t')
})

it('posts actions as JSON bodies', async () => {
  await trackAction('x', 'meta', {resort: 'R'}, 't')
  await emptyBin('t'); await undo(5, 't'); await decide({shape: {type: 'Polygon', coordinates: []}, accept: true}, 't')
  const body = (i: number) => JSON.parse(String(calls[i].init?.body ?? 'null'))
  expect(calls.map(c => [c.init?.method, c.url.replace(/^.*\/day/, '/day')])).toEqual([
    ['POST', '/day/studio/track'], ['POST', '/day/studio/bin/empty'], ['POST', '/day/studio/undo'], ['POST', '/day/studio/decision']])
  expect(body(0)).toEqual({id: 'x', action: 'meta', resort: 'R'})
  expect(body(2)).toEqual({id: 5})
})

it('sends many tracks as one batch call', async () => {
  await studioBatch('t', ['a', 'b'], 'hide')
  expect(calls).toHaveLength(1)
  expect(calls[0].init?.method).toBe('POST'); expect(calls[0].url).toMatch(/\/day\/studio\/tracks$/)
  expect(JSON.parse(String(calls[0].init?.body))).toEqual({ids: ['a', 'b'], action: 'hide', body: {}})
})

it('asks to put the previous map back, naming the one on screen', async () => {
  await undoMap('20261222-0217-beef123', 't')
  expect(calls[0].url).toMatch(/\/day\/studio\/undo-map$/)
  expect(calls[0].init?.method).toBe('POST')
  expect(JSON.parse(String(calls[0].init?.body))).toEqual({from: '20261222-0217-beef123'})
})

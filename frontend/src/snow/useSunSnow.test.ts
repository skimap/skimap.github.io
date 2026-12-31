// @vitest-environment jsdom
import {renderHook, waitFor} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import type {Tapped} from '../map/tapRun'
import {useSunSnow} from './useSunSnow'

const AT: [number, number] = [47.2, 12.7]
const look = (run: Tapped | null, recorded = true, hidden: string[] = []) => {
  const tap = {at: AT, run}
  return renderHook(() => useSunSnow({map: null, tap, statsUrl: 'https://x/segments.json', aspect: 90, recorded, hidden})).result
}
afterEach(() => vi.unstubAllGlobals())

it('is the place that the card of the section asks about', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({s1: {heading: 200, avg: -31, max: 40, c: [12.71, 47.21]}})))
  const got = look({segment: 's1'})
  expect(got.current).toBe('wait')
  await waitFor(() => expect(got.current).toEqual({place: {at: AT, run: 's1', aspect: 200, slope: 31}, slope: true}))
  const gone = look({segment: 's2'})
  await waitFor(() => expect(gone.current).toEqual({place: {at: AT, run: 'sun', aspect: 90, slope: null}, slope: false}))
})
it('finds the section by the run it covers, unless the sections are switched off or it was taken off the map', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({s1: {heading: 200, avg: -31, max: 40, c: [12.71, 47.21]}})))
  const covered = {estimate: {id: 'way7', name: null, diff: null, avg: -22, max: 30, len: 900, drop: 200, seg: 's1'}}
  const got = look(covered)
  await waitFor(() => expect(got.current).toMatchObject({place: {run: 's1', aspect: 200, slope: 31}}))
  const run = {place: {at: AT, run: 'way7', aspect: null, slope: 22}, slope: true}
  expect(look(covered, false).current).toEqual(run)
  expect(look(covered, true, ['s1']).current).toEqual(run)
})
it('is the official run where nobody recorded, and the bare run of the sun data where no slope is known', () => {
  const estimate = {id: 'way7', name: null, diff: null, avg: -22.4, max: 30, len: 900, drop: 200}
  expect(look({estimate}).current).toEqual({place: {at: AT, run: 'way7', aspect: null, slope: 22.4}, slope: true})
  for (const run of [null, {descent: 3}]) expect(look(run).current).toEqual({place: {at: AT, run: 'sun', aspect: 90, slope: null}, slope: false})
  expect(renderHook(() => useSunSnow({map: null, tap: null, statsUrl: undefined, aspect: null, recorded: true, hidden: []})).result.current).toBeNull()
})

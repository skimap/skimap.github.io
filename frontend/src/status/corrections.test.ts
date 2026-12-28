// @vitest-environment jsdom
import {act, cleanup, renderHook} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {readCorrections, useCorrections} from './corrections'
import {reportingNear} from './useStatus'
import type {EuArea} from '../map/euAreas'

const MORNING = new Date(2026, 11, 8, 10, 0), TOMORROW = new Date(2026, 11, 9, 8, 0)
beforeEach(() => { localStorage.clear(); vi.useFakeTimers({now: MORNING}) })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('what the person knows better', () => {
    it('is kept on the device, and taken back', () => {
        const {result} = renderHook(() => useCorrections(MORNING))
        act(() => result.current.mark(['a', 'b'], true))
        act(() => result.current.setOff(true))
        expect(renderHook(() => useCorrections(MORNING)).result.current).toMatchObject({open: new Set(['a', 'b']), off: true})
        act(() => result.current.mark(['a', 'b'], false))
        act(() => result.current.setOff(false))
        expect(result.current).toMatchObject({open: new Set(), off: false})
        expect(localStorage.length).toBe(0)
    })
    it('ends with the day, also in an app that stays open', () => {
        const {result, rerender} = renderHook(({now}) => useCorrections(now), {initialProps: {now: MORNING}})
        act(() => { result.current.mark(['a'], true); result.current.setOff(true) })
        vi.setSystemTime(TOMORROW)
        rerender({now: TOMORROW})
        expect(result.current).toMatchObject({open: new Set(), off: false})
        act(() => result.current.mark(['b'], true))
        expect([...result.current.open]).toEqual(['b'])
    })
    it('nothing comes from a broken or an old note', () => {
        for (const raw of [null, '', '{', '[]', '{"day":"2026-12-07","open":["a"],"off":true}', '{"day":"2026-12-08","open":7}']) {
            expect(readCorrections(raw, '2026-12-08')).toEqual({open: new Set(), off: false})
        }
    })
})

describe('the areas that report near a route', () => {
    const area = (id: string, lat: number, status = true): EuArea => ({id, name: id, lat, lon: 12, country: null, ...(status ? {status: 's'} : {})})
    it('are the nearest four within 15 km that have reports', () => {
        const all = [area('far', 47.2), area('b', 47.05), area('a', 47.01), area('silent', 47, false), area('c', 47.06), area('d', 47.07), area('e', 47.08)]
        expect(reportingNear(all, [[47, 12]])).toEqual(['a', 'b', 'c', 'd'])
        expect(reportingNear(all, [[46, 12], [47.2, 12]])).toEqual(['far', 'e', 'd'])
    })
})

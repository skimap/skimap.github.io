// @vitest-environment jsdom
import {act, cleanup, renderHook} from '@testing-library/react'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {g, ll} from './testNet'
import type {Reported} from './reported'
import {troubleOf, useWays, type Plan} from './useWays'
import {closedEdges} from './ways'

const top = ll(0, 3000), valley = ll(0, 0), NONE = new Set<number>()
const STOPS: Plan['stops'] = []
const plan = (over: Partial<Plan> = {}): Plan => ({graph: g, open: true, from: top, to: valley, mode: 'fastest', noLifts: false, sunny: false, field: null, sunStatus: 'off',
    stops: STOPS, avoid: NONE, leave: null, close: '16:00', following: false, again: 0, intent: 'a', ...over})
const names = (ways: {result: {steps: {name: string | null}[]}}[] | undefined) => ways?.map(w => w.result.steps.map(s => s.name).join())

beforeEach(() => { vi.useFakeTimers({now: new Date(2026, 11, 8, 10, 0)}) })
afterEach(() => { cleanup(); vi.useRealTimers() })
const start = (over: Partial<Plan> = {}) => {
    const h = renderHook((p: Plan) => useWays(p), {initialProps: plan(over)})
    return {...h, settle: () => act(() => { vi.runAllTimers() })}
}

describe('the ways to choose from', () => {
    it('has the first way at once, and the others after it', () => {
        const {result, settle} = start()
        expect(names(result.current.computed?.ways)).toEqual(['Mid'])
        expect(result.current.computed?.settled).toBe(false)
        settle()
        expect(names(result.current.computed?.ways)).toEqual(['Mid', 'West', 'East'])
        expect(result.current.computed).toMatchObject({settled: true, at: 0})
    })
    it('keeps the others on show while it looks for them again, when only the clock was read again', () => {
        const {result, rerender, settle} = start()
        settle()
        act(() => result.current.choose(2))
        rerender(plan({again: 1}))
        expect(names(result.current.computed?.ways)).toEqual(['Mid', 'West', 'East'])
        expect(result.current.computed).toMatchObject({settled: false, at: 2})
        settle()
        expect(names(result.current.computed?.ways)).toEqual(['Mid', 'West', 'East'])
        expect(result.current.computed).toMatchObject({settled: true, at: 2})
        rerender(plan({mode: 'red', intent: 'b'}))
        expect(result.current.computed!.ways).toHaveLength(1)
    })
    it('keeps the chosen way when the clock is read again or the person has moved, and drops it for another plan', () => {
        const {result, rerender, settle} = start()
        settle()
        act(() => result.current.choose(2))
        expect(names([result.current.computed!.ways[result.current.computed!.at]])).toEqual(['East'])
        rerender(plan({again: 1, from: ll(0, 3010)}))
        expect(names([result.current.computed!.ways[result.current.computed!.at]])).toEqual(['East'])
        settle()
        expect(names([result.current.computed!.ways[result.current.computed!.at]])).toEqual(['East'])
        expect(result.current.computed!.ways).toHaveLength(3)
        rerender(plan({mode: 'red', intent: 'b'}))
        expect(result.current.computed!.at).toBe(0)
    })
    it('follows the chosen way, alone, also when Go changes where it starts', () => {
        const {result, rerender, settle} = start()
        settle()
        act(() => result.current.choose(1))
        rerender(plan({following: true, intent: 'me'}))
        expect(names(result.current.computed?.ways)).toEqual(['West'])
        rerender(plan({following: true, intent: 'me', from: ll(-750, 2250)}))
        settle()
        expect(names(result.current.computed?.ways)).toEqual(['West'])
    })
    it('drops a search that the next plan has made old', () => {
        const {result, rerender, settle} = start()
        rerender(plan({avoid: new Set([0, 1]), intent: 'b'}))
        rerender(plan({avoid: new Set([2, 3]), intent: 'c'}))
        settle()
        expect(names(result.current.computed?.ways)).toEqual(['Mid', 'East'])
    })
    it('says that the avoided places are in the way', () => {
        const {result} = start({avoid: closedEdges(g, [{at: ll(0, 2000), kind: 'run'}, {at: ll(-1500, 1500), kind: 'run'}, {at: ll(1500, 1500), kind: 'run'}, {at: ll(3000, 1500), kind: 'run'}])})
        expect(result.current.computed).toMatchObject({ways: [], trouble: {kind: 'avoided'}, settled: true})
    })
    it('says which stop is out of reach', () => {
        const {result} = start({stops: [ll(0, 1500), ll(9000, 9000)]})
        expect(result.current.computed?.trouble).toEqual({kind: 'stop', stop: 1, off: true})
    })
})

describe('breaks', () => {
    const stops = [valley]
    const totals = (c: {ways: {result: {total: number}}[]} | null) => c!.ways.map(w => Math.round(w.result.total))
    it('a changed one keeps the chosen way, and every way has its times at once', () => {
        const {result, rerender, settle} = start({to: top, stops, pauses: [0]})
        settle()
        const before = totals(result.current.computed)
        expect(before.length).toBeGreaterThan(1)
        act(() => result.current.choose(1))
        const chosen = names([result.current.computed!.ways[1]])
        rerender(plan({to: top, stops, pauses: [45]}))
        expect(totals(result.current.computed).every(t => t > 2700)).toBe(true)
        settle()
        expect(names([result.current.computed!.ways[result.current.computed!.at]])).toEqual(chosen)
        expect(totals(result.current.computed)).toEqual(before.map(t => t + 2700))
    })
    it('the rest of the way leaves when the running one ends, and now once it is over', () => {
        const {result, rerender} = start({following: true, until: Date.now() + 1800_000})
        expect(result.current.computed!.depart.getTime()).toBe(Date.now() + 1800_000)
        rerender(plan({following: true, until: Date.now() - 1000}))
        expect(result.current.computed!.depart.getTime()).toBe(Date.now())
    })
})

describe('what is reported closed', () => {
    const of = (name: string, ...edges: number[]): Reported => ({name, lift: name === 'Lift', grade: 1, lines: [name], edges, at: '2026-12-08T09:40:00+01:00'})
    const mid = of('Mid', 0, 1), west = of('West', 2, 3), lift = of('Lift', 7)
    it('is left out, and named where the way would go over it', () => {
        const {result, settle} = start({shut: [mid, lift]})
        settle()
        expect(names(result.current.computed?.ways)).toEqual(['West', 'East'])
        expect(result.current.computed?.shut).toEqual({out: [mid], only: false})
    })
    it('is not named where the way would not go there anyway', () => {
        expect(start({shut: [west]}).result.current.computed?.shut).toEqual({out: [], only: false})
    })
    it('is used where nothing else leads there', () => {
        const {result} = start({from: valley, to: top, shut: [lift]})
        expect(names(result.current.computed?.ways)).toEqual(['Lift'])
        expect(result.current.computed).toMatchObject({shut: {out: [], only: true}, trouble: null})
    })
    it('counts for today only: with the lifts stopped the way is of tomorrow', () => {
        vi.setSystemTime(new Date(2026, 11, 8, 17, 0))
        const {result} = start({from: valley, to: top, shut: [lift]})
        expect(result.current.computed).toMatchObject({why: 'stopped', shut: {out: [], only: false}})
        expect(names(result.current.computed?.ways)).toEqual(['Lift'])
    })
    it('is not what an avoided place is blamed for', () => {
        const avoid = closedEdges(g, [{at: ll(0, 1500), kind: 'lift'}])
        expect(start({from: valley, to: top, avoid, shut: [mid]}).result.current.computed?.trouble).toEqual({kind: 'avoided'})
    })
})

describe('troubleOf', () => {
    const no = (reason: 'start-off-network' | 'end-off-network' | 'no-route', leg?: number) => ({ok: false as const, reason, leg})
    it('blames nobody when the start or the destination itself is off', () => {
        expect(troubleOf(no('end-off-network', 2), 2, () => false)).toBeNull()
        expect(troubleOf(no('start-off-network', 0), 2, () => false)).toBeNull()
        expect(troubleOf(no('no-route'), 0, () => false)).toBeNull()
    })
    it('blames the last stop when there is no way on from it', () => {
        expect(troubleOf(no('no-route', 2), 2, () => false)).toEqual({kind: 'stop', stop: 1, off: false})
    })
})

describe('an agreed way that was left', () => {
    const via = [ll(-750, 2250)]
    it('is taken up again from above its points, and given up below them', () => {
        const over = {through: true, stops: via, following: true}
        const {result, rerender} = start(over)
        expect(names(result.current.computed?.ways)).toEqual(['West'])
        rerender(plan({...over, from: ll(0, 1500)})) // half way down the other slope: back up with the lift would take 20 minutes
        expect(names(result.current.computed?.ways)).toEqual(['Mid'])
    })
})

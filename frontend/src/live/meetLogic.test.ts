import {describe, expect, it} from 'vitest'
import {autoGoReady, decideAutoGo, cleanLabel, everyoneMin, meetKey, meetRouteStart, clearedRouteStart, memberEta, nextBanner, sortByEta, type BannerMemory} from './meetLogic'
import type {Meet, Member} from './client'

const M = 1 / 111195
const meet = {lat: 47, lon: 12}
const mem = (id: string, o: Partial<Member> = {}): Member =>
  ({id, name: id, lat: null, lon: null, acc: null, age: 0, eta: null, ...o})
const at = (dm: number) => ({lat: 47 + dm * M, lon: 12})

describe('memberEta', () => {
  it('posted eta, aged', () => {
    expect(memberEta(mem('a', {eta: 360, age: 0}), meet)).toEqual({kind: 'min', min: 6})
    expect(memberEta(mem('a', {eta: 360, age: 120}), meet)).toEqual({kind: 'min', min: 4})
    expect(memberEta(mem('a', {eta: 30}), meet)).toEqual({kind: 'min', min: 1})
  })
  it('stale eta falls back to distance', () => {
    const v = memberEta(mem('a', {eta: 100, age: 400, ...at(1200)}), meet)
    expect(v.kind).toBe('away')
    if (v.kind === 'away') expect(v.metres).toBeCloseTo(1200, -1)
  })
  it('there / away / unknown', () => {
    expect(memberEta(mem('a', {eta: 0}), meet)).toEqual({kind: 'there'})
    expect(memberEta(mem('a', at(40)), meet)).toEqual({kind: 'there'})
    expect(memberEta(mem('a', at(1200)), meet).kind).toBe('away')
    expect(memberEta(mem('a'), meet)).toEqual({kind: 'unknown'})
  })
  it('elapsed adds to age', () => {
    expect(memberEta(mem('a', {eta: 360, age: 0}), meet, 120)).toEqual({kind: 'min', min: 4})
    expect(memberEta(mem('a', {eta: 100, age: 200, ...at(1200)}), meet, 200).kind).toBe('away')
  })
})

const five = () => [
  mem('there', {eta: 0}), mem('away', at(1200)), mem('nine', {eta: 540}), mem('unk'), mem('five', {eta: 300}),
]
describe('sortByEta / everyoneMin', () => {
  it('orders latest first', () => {
    expect(sortByEta(five(), meet).map(m => m.id)).toEqual(['nine', 'five', 'away', 'unk', 'there'])
  })
  it('everyone', () => {
    expect(everyoneMin([mem('t', {eta: 0}), mem('f', {eta: 300}), mem('n', {eta: 540})], meet)).toBe(9)
    expect(everyoneMin([mem('t', {eta: 0}), mem('u', {eta: 0})], meet)).toBeNull()
    expect(everyoneMin([mem('a', at(1200)), mem('u')], meet)).toBeNull()
  })
})

describe('cleanLabel', () => {
  it('cleans', () => {
    expect(cleanLabel('a‮b\n')).toBe('ab')
    expect(cleanLabel('  Top ')).toBe('Top')
    expect(cleanLabel(null)).toBe('')
    const out = cleanLabel('😀'.repeat(50))
    expect(Array.from(out).length).toBe(40)
    expect(out).toBe('😀'.repeat(40))
  })
})

const mk = (o: Partial<Meet> = {}): Meet => ({lat: 47, lon: 12, label: 'Top', mode: 'blue', noLifts: false, by: 'a', age: 0, ...o})
const members = [mem('a', {name: 'Anna'}), mem('me', {name: 'Me'})]
const start: BannerMemory = {seen: null, at: null}
const go = (m: BannerMemory, meetV: Meet | null | undefined, over: {members?: Member[]; followTo?: [number, number] | null} = {}) =>
  nextBanner(m, meetV, over.members ?? members, 'me', over.followTo ?? null)

describe('nextBanner', () => {
  it('(a) first meet by another', () => {
    const m = mk()
    const r = go(start, m)
    expect(r.banner).toEqual({kind: 'set', name: 'Anna', label: 'Top'})
    expect(r.memory.seen).toBe(meetKey(m))
  })
  it('(b) same again', () => {
    const m = mk()
    expect(go(go(start, m).memory, m).banner).toBeNull()
  })
  it('(c) moved by another member', () => {
    const r1 = go(start, mk())
    expect(go(r1.memory, mk({lat: 47.01, by: 'a'})).banner?.kind).toBe('set')
  })
  it('(d) own meet', () => {
    const m = mk({by: 'me'})
    const r = go(start, m)
    expect(r.banner).toBeNull()
    expect(r.memory.seen).toBe(meetKey(m))
  })
  it('(e) setter gone', () => {
    expect(go(start, mk({by: 'zed'})).banner?.name).toBe('?')
  })
  it('(f) following a point near the previous one -> moved', () => {
    const r1 = go(start, mk())
    const r2 = go(r1.memory, mk({lat: 47 + 200 * M}), {followTo: [47 + 10 * M, 12]})
    expect(r2.banner).toMatchObject({kind: 'moved'})
  })
  it('(g) following something far from old point -> set', () => {
    const r1 = go(start, mk())
    const r2 = go(r1.memory, mk({lat: 47 + 400 * M}), {followTo: [47 + 200 * M, 12]})
    expect(r2.banner?.kind).toBe('set')
  })
  it('(h) following the new point -> none', () => {
    const r1 = go(start, mk())
    const r2 = go(r1.memory, mk({lat: 47 + 400 * M}), {followTo: [47 + 400 * M, 12]})
    expect(r2.banner).toBeNull()
  })
  it('(i) null clears memory', () => {
    const m = mk()
    const r1 = go(start, m)
    const r2 = go(r1.memory, null)
    expect(r2).toEqual({memory: {seen: null, at: null}, banner: null})
    expect(go(r2.memory, m).banner?.kind).toBe('set')
  })
  it('(j) undefined leaves memory', () => {
    const r1 = go(start, mk())
    expect(go(r1.memory, undefined)).toEqual({memory: r1.memory, banner: null})
  })
})

describe('autoGoReady / meetRouteStart', () => {
  it('autoGoReady', () => {
    expect(autoGoReady([47, 12], {to: [47, 12]})).toBe(true)
    expect(autoGoReady([47, 12], null)).toBe(false)
    expect(autoGoReady(null, {to: [47, 12]})).toBe(false)
    expect(autoGoReady([47, 12], {to: [47 + 6 * M, 12]})).toBe(false)
  })
  it('meetRouteStart', () => {
    const a = meetRouteStart({lat: 47, lon: 12, mode: 'red', noLifts: true}, 'n1')
    expect(a.initial).toEqual({to: [47, 12], mode: 'red', noLifts: true})
    expect('from' in a.initial).toBe(false)
    expect(a.key).not.toBe(meetRouteStart({lat: 47, lon: 12, mode: 'red', noLifts: true}, 'n2').key)
  })
})

describe('clearedRouteStart', () => {
  it('is a new, empty start each time, so the route sheet remounts without the cleared route', () => {
    const a = clearedRouteStart('n1')
    expect(a.initial).toBeUndefined()
    expect(a.key).not.toBe('default')
    expect(a.key).not.toBe(clearedRouteStart('n2').key)
  })
})

describe('decideAutoGo', () => {
  const pending = {to: [47, 12] as [number, number], key: 'new'}
  const ok = {to: [47, 12] as [number, number]}
  it('no pending: nothing', () => {
    expect(decideAutoGo(null, {key: 'new', settled: true, planned: ok})).toEqual({go: false, pending: null})
  })
  it('a stale plan from the previous sheet: no Go, stays armed', () => {
    expect(decideAutoGo(pending, {key: 'old', settled: true, planned: ok})).toEqual({go: false, pending})
  })
  it('still loading: stays armed', () => {
    expect(decideAutoGo(pending, {key: 'new', settled: false, planned: null})).toEqual({go: false, pending})
  })
  it('first result ok and ready: Go once and disarm', () => {
    expect(decideAutoGo(pending, {key: 'new', settled: true, planned: ok})).toEqual({go: true, pending: null})
  })
  it('first result no way: disarm, no Go; a later ok does not Go', () => {
    const r = decideAutoGo(pending, {key: 'new', settled: true, planned: null})
    expect(r).toEqual({go: false, pending: null})
    expect(decideAutoGo(r.pending, {key: 'new', settled: true, planned: ok})).toEqual({go: false, pending: null})
  })
  it('first result ok but to somewhere else: disarm, no Go', () => {
    expect(decideAutoGo(pending, {key: 'new', settled: true, planned: {to: [47 + 6 * M, 12]}})).toEqual({go: false, pending: null})
  })
})

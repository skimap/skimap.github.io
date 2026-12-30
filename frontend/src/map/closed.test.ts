import {createExpression, featureFilter} from '@maplibre/maplibre-gl-style-spec'
import {describe, expect, it} from 'vitest'
import {closedValue, faint, storedClosed, veilFilters} from './closed'
import type {Manifest} from './manifest'
import {buildStyle} from './style'

const M: Manifest = {version: 'v', built: '', sun: 'v/sun.bin', tracks: 'v/t.pmtiles', descents: 'v/d.json', europe: 'v/e.pmtiles', surface: 'v/s.pmtiles', segments: 'v/g.pmtiles', glyphs: 'g', sprite: 's'}
const ID = 'aaaaaaaaa1' + 'f'.repeat(30)
const style = (closed: string[], view: 'piste' | 'sun' = 'piste', estimate: string | null = null, detail = false) =>
    buildStyle(M, view, 'en', null, null, null, [], [], false, undefined, [], detail, estimate, true, true, closed).layers
const order = (layers: {id: string}[], id: string) => layers.findIndex(l => l.id === id)

/** What a map would do with the expression for a line with this id. */
const opacity = (value: unknown, id: string) => {
    if (typeof value === 'number') return value
    const e = createExpression(value)
    if (e.result !== 'success') throw new Error(JSON.stringify(e.value))
    return e.value.evaluate({zoom: 15}, {type: 2, properties: {id}} as never)
}
const lies = (filter: unknown, id: string, kind = 'run') => featureFilter(filter as never).filter({zoom: 15}, {type: 2, properties: {id, kind}} as never)

describe('closed lines', () => {
    it('are drawn faint, by the beginning of their id', () => {
        expect(opacity(faint(1, ['aaaaaaaaa1']), ID)).toBeCloseTo(0.3)
        expect(opacity(faint(1, ['aaaaaaaaa1']), 'b' + ID)).toBe(1)
        expect(faint(0.35, [])).toBe(0.35)
    })
    it('have snow over them, but not the picked one', () => {
        const runs = (closed: string[], picked: string | null, id: string) => lies(veilFilters(closed, picked)['closed-runs'], id)
        expect([runs(['aaaaaaaaa1'], null, ID), runs(['aaaaaaaaa1'], null, 'b' + ID), runs(['aaaaaaaaa1'], ID, ID), runs([], null, ID)]).toEqual([true, false, false, false])
        expect([lies(veilFilters(['aaaaaaaaa1'], null)['closed-lifts'], ID, 'run'), lies(veilFilters(['aaaaaaaaa1'], null)['closed-lifts'], ID, 'lift')]).toEqual([false, true])
    })
    it('show the lift whose card is open as it is, also beside a shown day', () => {
        expect(opacity(faint(1, ['aaaaaaaaa1'], ID), ID)).toBe(1)
        expect(opacity(faint(0.35, ['aaaaaaaaa1'], ID), ID)).toBe(1)
        expect(opacity(faint(0.35, [], ID), 'b' + ID)).toBe(0.35)
        expect(opacity(faint(1, ['aaaaaaaaa1', 'baaaaaaaaa'], 'b' + ID), ID)).toBeCloseTo(0.3)
        const lifts = (picked: string | null) => lies(veilFilters(['aaaaaaaaa1'], null, picked)['closed-lifts'], ID, 'lift')
        expect([lifts(null), lifts(ID), lifts('b' + ID)]).toEqual([true, false, true])
    })
    it('lie above the colours and under a picked section and the names', () => {
        const all = style(['aaaaaaaaa1'])
        for (const below of ['eu-runs', 'pieces-piste', 'surface-wash', 'segment-grade']) expect(order(all, below), below).toBeLessThan(order(all, 'closed-runs'))
        for (const above of ['segment-selected-casing', 'run-names', 'lift-names']) expect(order(all, above), above).toBeGreaterThan(order(all, 'closed-covered'))
        expect(opacity((all.find(l => l.id === 'lift-names')!.paint as Record<string, unknown>)['text-opacity'], ID)).toBeCloseTo(0.3)
    })
    it('have snow over the recorded rides of a lift, under the slopes', () => {
        const all = style(['aaaaaaaaa1'])
        expect(order(all, 'closed-lifts')).toBe(order(all, 'pieces-lifts') + 1)
        expect(order(all, 'closed-lifts')).toBeLessThan(order(all, 'pieces-piste'))
    })
    it('have snow in the Steepness view only, and never in the Studio', () => {
        const shown = (l: ReturnType<typeof style>) => l.find(x => x.id === 'closed-runs')?.layout?.visibility
        expect([shown(style([])), shown(style([], 'sun')), shown(style([], 'piste', null, true))]).toEqual(['visible', 'none', undefined])
    })
})

it('the switch is on until it is turned off', () => {
    expect([null, 'x', closedValue(true), closedValue(false)].map(storedClosed)).toEqual([true, true, true, false])
})

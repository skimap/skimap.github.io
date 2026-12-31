// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {parseReport, parseTies, type ResortStatus} from '../status/status'
import LiftSheet, {type LiftStatus} from './LiftSheet'

vi.mock('../i18n', async real => {
    const m = await real<typeof import('../i18n')>()
    return {...m, useLang: () => ({t: (k: keyof typeof m.STRINGS.en) => m.STRINGS.en[k], lang: 'en'})}
})
afterEach(cleanup)

const NOW = new Date('2026-12-30T15:00:00+01:00')
const LIFT = {id: 'aaaaaaaaa1' + 'f'.repeat(30), name: 'Gipfelbahn', at: [47, 12] as [number, number]}
const own = (open: string[] = []) => ({open: new Set(open), off: false, mark: vi.fn(), setOff: vi.fn()})
const known = (state: string, at = '2026-12-30T13:40:00+01:00'): ResortStatus => ({
    ties: parseTies({format: 1, resorts: [{key: 'at/a', name: 'A', lifts: {Bahn: ['aaaaaaaaa1']}, slopes: {}, hours: {Bahn: ['2026-12-05', '2027-04-11', '08:15', '16:30']}}]})[0],
    report: parseReport({open: 'open', at, l: [['Bahn', 'chairlift', state]], r: []})!})
const show = (over: Partial<LiftStatus> = {}, more: Partial<Parameters<typeof LiftSheet>[0]> = {}) => {
    render(<LiftSheet lift={LIFT} onClose={() => {}} status={{all: [], now: NOW, own: own(), waiting: false, faint: [], ...over}} {...more}/>)
    return [...screen.getByTestId('lift-sheet').querySelectorAll('p')].map(p => p.textContent!.replace(/\u00a0/g, ' '))
}

it('says that a faint lift is closed, since when that is known, and that it is faint for that', () => {
    expect(show({all: [known('c')], faint: ['aaaaaaaaa1']})).toEqual(['Chairlift', 'Closed, as of 13:40', 'That is why it is faint on the map.'])
    expect(screen.getByRole('heading', {name: 'Gipfelbahn'})).toBeTruthy()
})
it('says so of one that is being prepared', () => {
    expect(show({all: [known('p')], faint: ['aaaaaaaaa1']})).toContain('Being prepared, as of 13:40')
})
it('does not speak of faint where the map draws it like the others', () => {
    expect(show({all: [known('c', '2026-12-29T13:40:00+01:00')]})).toEqual(['Chairlift', 'Yesterday at 13:40: closed'])
})
it('gives the hours of an open one', () => {
    expect(show({all: [known('o')]})).toEqual(['Chairlift', 'Open, as of 13:40', 'Today: 08:15–16:30'])
})
it('says that there is no report, but not while one can still come', () => {
    expect(show()).toEqual(['Lift', 'We have no report on this lift.'])
    cleanup()
    expect(show({waiting: true})).toEqual(['Lift'])
    cleanup()
    expect(show({all: [known('u')]})).toEqual(['Chairlift', 'We have no report on this lift.', 'Today: 08:15–16:30'])
})
it('takes "It is open"', () => {
    const mine = own()
    show({all: [known('c')], faint: ['aaaaaaaaa1'], own: mine})
    fireEvent.click(screen.getByRole('button', {name: 'It is open'}))
    expect(mine.mark).toHaveBeenCalledWith(['aaaaaaaaa1'], true)
})
it('leads there, and offers itself to a planned route', () => {
    const onRouteHere = vi.fn(), onStop = vi.fn(), onAvoid = vi.fn()
    show({}, {onRouteHere, place: {onStop, onAvoid}})
    for (const name of ['Route here', 'Stop here', 'Avoid this']) fireEvent.click(screen.getByRole('button', {name}))
    expect([onRouteHere, onStop, onAvoid].map(f => f.mock.calls.length)).toEqual([1, 1, 1])
})
it('says nothing about open or closed where nobody can be asked', () => {
    show({}, {status: undefined})
    expect(screen.getByTestId('lift-sheet').textContent).toBe('Lift')
})

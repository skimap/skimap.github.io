// @vitest-environment jsdom
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import type {Reported} from '../route/reported'
import type {ResortStatus} from '../status/status'
import ReportedClosed, {type RouteReports} from './ReportedClosed'
import {StatusNote} from './StatusNote'

vi.mock('../i18n', async real => {
    const m = await real<typeof import('../i18n')>()
    return {...m, useLang: () => ({t: (k: keyof typeof m.STRINGS.en) => m.STRINGS.en[k], lang: 'en'})}
})
afterEach(cleanup)
const NOW = new Date('2026-12-08T14:00:00+01:00')
const thing = (name: string): Reported => ({name, lift: true, grade: null, lines: [name], edges: [1], at: '2026-12-08T13:40:00+01:00'})
const show = (over: Partial<RouteReports>) => render(<ReportedClosed lang="en" nameOf={r => r.name!} reports={{out: [], on: [], mine: [], now: NOW, onMark: () => {}, ...over}}/>)

describe('what the route window says about the reports', () => {
    it('nothing where they change nothing', () => {
        expect(show({}).container.innerHTML).toBe('')
    })
    it('names what was left out with the time of the report, and takes "It is open"', () => {
        const onMark = vi.fn(), a = thing('A')
        show({out: [a], onMark})
        expect(screen.getByText('Left out, reported closed')).toBeTruthy()
        expect(screen.getByText(/Closed, as.of.13:40/)).toBeTruthy()
        fireEvent.click(screen.getByRole('button', {name: 'A: It is open'}))
        expect(onMark).toHaveBeenCalledWith(a, true)
    })
    it('warns where there is no other way', () => {
        show({on: [thing('A')], out: [thing('B')]})
        expect(screen.getByRole('alert').textContent).toBe('There is no other way: this one uses what is reported closed')
        expect(screen.queryByText('B')).toBeNull()
    })
    it('takes a mark back', () => {
        const onMark = vi.fn(), a = thing('A')
        show({mine: [a], onMark})
        fireEvent.click(screen.getByRole('button', {name: 'A: Undo'}))
        expect(onMark).toHaveBeenCalledWith(a, false)
    })
    it('shows three, and the others after a tap', () => {
        show({out: ['A', 'B', 'C', 'D', 'E'].map(thing)})
        expect(screen.getAllByRole('listitem')).toHaveLength(3)
        fireEvent.click(screen.getByRole('button', {name: '2 more reported closed'}))
        expect(screen.getAllByRole('listitem')).toHaveLength(5)
    })
})

describe('the card of a slope', () => {
    const report = (state: 'o' | 'c', at = '2026-12-08T13:40:00+01:00') => [{ties: {key: 'k', name: 'K', site: '', lifts: {}, slopes: {'1': ['abcdefghij']}, hours: {}, spots: {}, runs: {}},
        report: {open: 'open', at, lifts: null, slopes: null, l: [], r: [{name: '1', kind: 'easy', state}], credit: []}}] as ResortStatus[]
    const own = (open: string[] = []) => ({open: new Set(open), off: false, mark: vi.fn(), setOff: vi.fn()})
    it('has "It is open" while it is reported closed today', () => {
        const mine = own()
        render(<StatusNote lines={['abcdefghijklmnop']} status={report('c')} now={NOW} own={mine}/>)
        fireEvent.click(screen.getByRole('button', {name: 'It is open'}))
        expect(mine.mark).toHaveBeenCalledWith(['abcdefghij'], true)
    })
    it('says so once it is marked', () => {
        render(<StatusNote lines={['abcdefghijklmnop']} status={report('c')} now={NOW} own={own(['abcdefghij'])}/>)
        expect(screen.getByText('You marked it open for today')).toBeTruthy()
        expect(screen.getByRole('button', {name: 'Undo'})).toBeTruthy()
    })
    it('has none for an open slope, nor for yesterday', () => {
        render(<StatusNote lines={['abcdefghijklmnop']} status={report('o')} now={NOW} own={own()}/>)
        render(<StatusNote lines={['abcdefghijklmnop']} status={report('c', '2026-12-07T13:40:00+01:00')} now={NOW} own={own()}/>)
        expect(screen.queryByRole('button')).toBeNull()
    })
})

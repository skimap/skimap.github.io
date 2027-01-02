// @vitest-environment jsdom
import {act} from 'react'
import {createRoot, type Root} from 'react-dom/client'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {LangProvider} from '../i18n'
import {parseReport, parseTies, type ResortStatus as Known} from '../status/status'
import type {Resort, ResortRun} from '../resort/resorts'
import ResortSigns, {forgetBoards} from './ResortSigns'
import {StatusNote} from './StatusNote'

const NOW = new Date('2026-12-28T15:00:00+01:00')
const known = (report = {}, ties = {}): Known => ({
    ties: parseTies({format: 1, resorts: [{key: 'at/a', name: 'Hintertux', site: 'https://www.resort.example/', lifts: {Bahn: ['aaaaaaaaa1']}, slopes: {2: ['bbbbbbbbb2']},
        hours: {Bahn: ['2026-12-05', '2027-04-11', '08:15', '16:30'], Sessel: ['2026-12-05', '2027-04-11', '08:30', '16:00']}, ...ties}]})[0],
    report: parseReport({open: 'open', at: '2026-12-28T13:40:00+01:00', lifts: [1, 2], slopes: [0, 1], credit: ['https://www.resort.example/live'],
        l: [['Bahn', 'gondola', 'o'], ['Sessel', 'chairlift', 'c']], r: [['2', 'difficult', 'c']], ...report})!})

let box: HTMLElement, root: Root
beforeEach(() => {
    (globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean}).IS_REACT_ACT_ENVIRONMENT = true
    localStorage.setItem('skimap.lang', 'en')
    box = document.body.appendChild(document.createElement('div'))
    root = createRoot(box)
})
afterEach(() => { act(() => root.unmount()); box.remove() })
const show = (ui: React.ReactNode) => act(() => root.render(<LangProvider>{ui}</LangProvider>))

const run = (over: Partial<ResortRun> = {}): ResortRun => ({name: '2 · Rote', signed: 1, len: 400, avg: 23, max: 38, sections: 2, steeper: 1, rec: 3, at: 's1', c: [14.9, 47.7], ...over})
const resort: Resort = {id: 'h', slug: 'hintertux', name: 'Hintertux', box: [14.8, 47.6, 15, 47.8], recordings: 5, marked: 3, runs: [run(), run({name: '3', at: 's3', steeper: 0, rec: 1})], missing: [{name: '4 · Neue', signed: 1, c: [14.8, 47.6]}]}
const did = {onRun: vi.fn(), onSpot: vi.fn(), onLift: vi.fn()}
const card = (here?: Known[]) => show(<ResortSigns resort={resort} status={{here, now: NOW}} {...did}/>)
const board = (id: string) => box.querySelector(`[data-testid="board-${id}"]`)!
const tap = (el: Element | null | undefined) => act(() => (el as HTMLElement).click())
const sign = (words: string) => box.querySelector(`[data-testid="sign"][aria-label^="${words}"]`)
const about = () => box.querySelector('[data-testid="sign-about"]')
const text = (el: Element | null) => el?.textContent?.replace(/\u00a0/g, ' ')
afterEach(forgetBoards)

it('says how much is open, and shows no sign until a tile is tapped', () => {
    card([known()])
    expect([text(board('lifts')), text(board('slopes'))]).toEqual(['Lifts1 of 2 openClosed: Sessel', 'Slopes0 of 1 open'])
    expect(box.querySelectorAll('[data-testid="sign"]')).toHaveLength(0)
    tap(board('lifts').querySelector('button'))
    expect([...box.querySelectorAll('[role="radio"]')].map(text)).toEqual(['Cabin1/1', 'Chair0/1'])
    expect([...box.querySelectorAll('[data-testid="sign"]')].map(s => s.getAttribute('aria-label'))).toEqual(['Bahn, Open'])
    expect(text(box.querySelector('[data-testid="resort-source"]'))).toBe("Reported today at 13:40. Source: LiftRadar, resort.exampleOpening hours on the resort's website")
})

it('tells about a tapped lift and leads to it on the map', () => {
    card([known({}, {spots: {Bahn: [11, 47]}})])
    tap(board('lifts').querySelector('button'))
    tap(sign('Bahn'))
    expect(text(about())).toBe('BahnOpenGondola · 08:15–16:30Show on the map')
    tap(about()!.querySelector('button'))
    expect(did.onLift).toHaveBeenCalledWith({line: 'aaaaaaaaa1', name: 'Bahn', at: [11, 47]})
})

it('tells about a tapped slope, recorded or not, and leads to it', () => {
    card([known()])
    tap(board('slopes').querySelector('button'))
    expect([...box.querySelectorAll('[data-testid="sign"]')].map(s => s.getAttribute('aria-label'))).toEqual(['3', '4 Neue, not recorded yet'])
    expect(text(box.querySelector('[data-testid="sign-key"]'))).toBe('not recorded yetclosedsteeper than marked')
    tap(sign('4 Neue'))
    expect(text(about())).toBe('4 · NeueNobody has recorded this one yet.Show on the map')
    tap(about()!.querySelector('button'))
    expect(did.onSpot).toHaveBeenCalledWith([14.8, 47.6])
    tap(sign('3'))
    expect(text(about())).toBe('Run 3average ≈23% · up to ≈38%Based on a single recordingShow on the map')
    tap([...box.querySelectorAll('[role="radio"]')].find(x => text(x)?.startsWith('Black')))
    tap(sign('2 Rote'))
    expect(text(about())).toBe('2 · RoteClosedaverage 23% · up to 38%Based on 3 recordings1 of its sections is steeper than markedShow on the map')
    tap(about()!.querySelector('button'))
    expect(did.onRun).toHaveBeenCalledWith(resort.runs[0])
})

it('is found as it was left behind a slope\'s card, and closed after the page was closed', () => {
    const again = () => { act(() => root.unmount()); root = createRoot(box); card([known()]) }
    card([known()])
    tap(board('slopes').querySelector('button'))
    tap(sign('3'))
    again()
    expect(text(about())).toContain('Run 3')
    forgetBoards()
    again()
    expect(box.querySelectorAll('[data-testid="sign"]')).toHaveLength(0)
})

it('names the resorts only where there are more, and the closed one', () => {
    card([known()])
    expect(box.textContent).not.toContain('Hintertux')
    card([known(), known({open: 'closed', lifts: null, slopes: null, l: [], r: []}, {key: 'at/b', name: 'Tux', site: 'https://tux.example/'})])
    expect(text(box.querySelector('[data-testid="resort-open"]'))).toBe('Tux: Closed, as of 13:40')
    expect(box.textContent).toContain('Hintertux: opening hours on its website')
})

it('shows the slopes without a word of what is open before the answer, without a report and with one of last month', () => {
    for (const k of [undefined, [], [known({open: null})], [known({at: '2026-12-10T13:40:00+01:00'})]]) {
        card(k)
        expect(text(box)).toBe('Slopes3')
    }
})

it('names the day of an older report', () => {
    card([known({at: '2026-12-27T13:40:00+01:00'})])
    expect(text(board('lifts'))).toContain('Lifts, yesterday at 13:40')
})

it('tells on the card of a slope whether it is open', () => {
    show(<StatusNote lines={['bbbbbbbbb2' + '0'.repeat(30)]} status={[known()]} now={NOW}/>)
    expect(box.textContent).toBe('Closed, as\u00a0of\u00a013:40')
    show(<StatusNote lines={['cccccccccc']} status={[known()]} now={NOW}/>)
    expect(box.innerHTML).toBe('')
})

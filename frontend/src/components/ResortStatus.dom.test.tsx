// @vitest-environment jsdom
import {act} from 'react'
import {createRoot, type Root} from 'react-dom/client'
import {afterEach, beforeEach, expect, it} from 'vitest'
import {LangProvider} from '../i18n'
import {parseReport, parseTies, type ResortStatus as Known} from '../status/status'
import ResortStatus, {StatusNote} from './ResortStatus'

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

it('says how much is open, and opens the list of lifts and slopes', () => {
    show(<ResortStatus known={[known()]} now={NOW}/>)
    const button = box.querySelector('button')!
    expect(button.textContent).toBe('1 of 2 lifts and 0 of 1 slope open, as\u00a0of\u00a013:40')
    expect(box.querySelectorAll('li')).toHaveLength(0)
    act(() => button.click())
    expect([...box.querySelectorAll('li')].map(l => [...l.querySelectorAll('span span, :scope > span:last-child')].map(s => s.textContent))).toEqual([
        ['Bahn', 'Gondola · 08:15–16:30', 'Open'], ['Sessel', 'Chairlift', 'Closed'], ['2', 'Closed']])
    expect([...box.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['https://www.resort.example/', 'https://liftradar.eu/', 'https://www.resort.example/live'])
})

it('names the resorts only where there are more', () => {
    show(<ResortStatus known={[known()]} now={NOW}/>)
    expect(box.textContent).not.toContain('Hintertux')
    show(<ResortStatus known={[known(), known({open: 'closed', l: [], r: []}, {key: 'at/b', name: 'Tux', site: ''})]} now={NOW}/>)
    expect(box.textContent).toContain('Hintertux')
    expect(box.textContent).toContain('TuxClosed, as\u00a0of\u00a013:40')
    expect(box.querySelectorAll('button')).toHaveLength(1)
})

it('shows nothing before the answer, without a report and with one of last week', () => {
    for (const k of [undefined, [], [known({open: null})], [known({at: '2026-12-10T13:40:00+01:00'})]]) {
        show(<ResortStatus known={k} now={NOW}/>)
        expect(box.innerHTML).toBe('')
    }
})

it('tells on the card of a slope whether it is open', () => {
    show(<StatusNote lines={['bbbbbbbbb2' + '0'.repeat(30)]} status={[known()]} now={NOW}/>)
    expect(box.textContent).toBe('Closed, as\u00a0of\u00a013:40')
    show(<StatusNote lines={['cccccccccc']} status={[known()]} now={NOW}/>)
    expect(box.innerHTML).toBe('')
})

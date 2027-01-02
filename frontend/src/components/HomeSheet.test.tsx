import {renderToStaticMarkup} from 'react-dom/server'
import {describe, expect, it} from 'vitest'
import type {Answer} from '../home/useLeave'
import {LangProvider} from '../i18n'
import type {HomeLift, WayHome} from '../route/home'
import HomeButton from './HomeButton'
import HomeRow from './HomeRow'
import HomeSheet, {type HomeSheetProps} from './HomeSheet'

const T = (h: number, m = 0) => h * 3600 + m * 60
const lift = (name: string, by: number, last: number, known: 'list' | 'typed' | 'guess' = 'list'): HomeLift => ({name, by, last: {at: last, known}})
const way = (state: 'none' | 'fine' | 'soon' | 'now' | 'late', lifts = [lift('Borest', T(15, 10), T(16, 30)), lift('Cir', T(16, 15), T(16, 30))]): Answer => ({kind: 'way', state, guess: lifts.some(l => l.last.known === 'guess'),
    way: {by: T(15, 9), secs: 3900, lifts, steps: [], keys: [], ends: [46, 11], walk: 0, black: true} satisfies WayHome})
const no = () => {}
const sheet = (o: Partial<HomeSheetProps>) => renderToStaticMarkup(<LangProvider><HomeSheet open onClose={no} home={{at: [46, 11], label: 'Hotel'}} answer={way('fine')} ownSpeed low={undefined} board={null} onBoard={no} onStart={no}
    onDown={no} onAsk={no} onMark={no} onHere={no} onRemove={no} onOpenAgain={no} onWay={no} {...o}/></LangProvider>).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const button = (a: Answer | null) => renderToStaticMarkup(<LangProvider><HomeButton answer={a} onClick={no}/></LangProvider>)
const row = (a: Answer | null, onHere?: () => void) => renderToStaticMarkup(<LangProvider><HomeRow answer={a} onHere={onHere} onRemove={no}/></LangProvider>)

describe('the sheet of the way home', () => {
    it('gives one time, each last ride and when to be there', () => {
        const s = sheet({})
        for (const x of ['Home to Hotel', 'Leave by 15:05', '1 h 5 min, 2 lifts, at your own speed', 'Borest last ride 16:30 by 15:10', 'Cir last ride 16:30 by 16:15', 'a black slope', 'Start']) expect(s).toContain(x)
        expect(s).not.toContain('Estimate')
    })
    it('a guess says so and asks for the time on the board', () => {
        const s = sheet({answer: way('fine', [lift('A', T(15, 15), T(15, 30), 'guess')])})
        for (const x of ['Leave by ≈15:05', 'Estimate.', 'count with 15:30', 'Last ride on the board', 'last ride perhaps 15:30']) expect(s).toContain(x)
    })
    it('too late: which lift, and the way down without one', () => {
        const s = sheet({answer: way('late'), low: {at: [46, 11], secs: 1080, name: 'Dantercëpies I', lift: true}})
        for (const x of ['has probably gone', 'last ride 16:30', 'the bottom of Dantercëpies I (18 min)', 'Way down', 'Show the way with lifts']) expect(s).toContain(x)
        expect(s).not.toContain('Start')
        expect(sheet({answer: way('late'), low: null})).toContain('cannot get lower')
    })
    it('a closed lift on the only way is named, and can be called open', () => {
        const s = sheet({answer: {kind: 'noway', shut: [{name: 'Cir', lift: true, grade: null, lines: ['x'], edges: [1], at: ''}]}, low: null})
        for (const x of ['no way home', 'reported closed', 'Cir', 'It is open']) expect(s).toContain(x)
    })
    it('a way over a closed slope, because a lift runs with no other way down, says so', () => {
        const over = (a: Answer): Answer => ({...a, doubt: {lift: 'Tremol 1', shut: [{name: '13', lift: false, grade: 1, lines: ['x'], edges: [1], at: ''}]}} as Answer)
        const s = sheet({answer: over(way('fine'))})
        for (const x of ['Leave by ≈15:05', 'Tremol 1 is running', '13', 'It is open', 'Start']) expect(s).toContain(x)
        expect(sheet({answer: over(way('none'))})).not.toContain('You can ski all the way')
        expect(button(over(way('none')))).toMatch(/Probably no lift needed.*\?<\/span>/)
        expect(row(over(way('none')))).toContain('Probably no lift needed')
        expect(s).not.toContain('Estimate')
    })
    it('without a home it asks for one, and says that it stays on the phone', () => {
        expect(sheet({home: null, answer: 'where'})).toMatch(/stays on this phone only.*Mark it on the map/)
    })
})

it('the button: calm, orange, red', () => {
    expect(button(way('fine'))).toMatch(/data-state="calm".*15:05/)
    expect(button(way('soon'))).toMatch(/data-state="soon".*15:05/)
    expect(button(way('now'))).toMatch(/data-state="bad".*Leave!/)
    expect(button(way('late'))).toMatch(/data-state="bad".*Too late/)
    expect(button(way('none'))).toContain('✓')
    expect(button(null)).not.toContain('<span>')
})
it('the line on a card', () => {
    expect(row(way('fine'), no)).toMatch(/From here: leave by 15:05.*I am staying here/)
    expect(row(way('fine'))).not.toContain('I am staying here')
    expect(row({kind: 'home'}, no)).toMatch(/This is your home.*I am not staying here any more/)
    expect(row(null)).toBe('')
})

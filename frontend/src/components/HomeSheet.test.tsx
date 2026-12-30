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
        for (const x of ['Haza: Hotel', 'Indulj 15:05-ig', '1 óra 5 perc, 2 felvonó, a saját tempódban', 'Borest utolsó menet 16:30 15:10-ig', 'Cir utolsó menet 16:30 16:15-ig', 'Fekete pálya', 'Indítás']) expect(s).toContain(x)
        expect(s).not.toContain('Becslés')
    })
    it('a guess says so and asks for the time on the board', () => {
        const s = sheet({answer: way('fine', [lift('A', T(15, 15), T(15, 30), 'guess')])})
        for (const x of ['Indulj ≈15:05-ig', 'Becslés.', '15:30-cal', 'Utolsó menet a táblán', 'utolsó menet talán 15:30']) expect(s).toContain(x)
    })
    it('too late: which lift, and the way down without one', () => {
        const s = sheet({answer: way('late'), low: {at: [46, 11], secs: 1080, name: 'Dantercëpies I', lift: true}})
        for (const x of ['valószínűleg elment', 'Cir : utolsó menet 16:30', 'Dantercëpies I alja (18 perc)', 'Út lefelé', 'Mutasd a felvonós utat']) expect(s).toContain(x)
        expect(s).not.toContain('Indítás')
        expect(sheet({answer: way('late'), low: null})).toContain('nem lehet lejjebb jutni')
    })
    it('a closed lift on the only way is named, and can be called open', () => {
        const s = sheet({answer: {kind: 'noway', shut: [{name: 'Cir', lift: true, grade: null, lines: ['x'], edges: [1], at: ''}]}, low: null})
        for (const x of ['nem találunk utat haza', 'zárva jelentették', 'Cir', 'Nyitva van']) expect(s).toContain(x)
    })
    it('without a home it asks for one, and says that it stays on the phone', () => {
        expect(sheet({home: null, answer: 'where'})).toMatch(/Csak ezen a telefonon marad.*Megjelölöm a térképen/)
    })
})

it('the button: calm, orange, red', () => {
    expect(button(way('fine'))).toMatch(/data-state="calm".*15:05/)
    expect(button(way('soon'))).toMatch(/data-state="soon".*15:05/)
    expect(button(way('now'))).toMatch(/data-state="bad".*Indulj!/)
    expect(button(way('late'))).toMatch(/data-state="bad".*Késő/)
    expect(button(way('none'))).toContain('✓')
    expect(button(null)).not.toContain('<span>')
})
it('the line on a card', () => {
    expect(row(way('fine'), no)).toMatch(/Innen haza: indulj 15:05-ig.*Itt lakom/)
    expect(row(way('fine'))).not.toContain('Itt lakom')
    expect(row({kind: 'home'}, no)).toMatch(/Ez az otthonod.*Már nem itt lakom/)
    expect(row(null)).toBe('')
})

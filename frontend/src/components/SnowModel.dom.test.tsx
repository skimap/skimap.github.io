// @vitest-environment jsdom
import {cleanup, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import type {SnowModelInfo} from '../day/client'
import {LangProvider} from '../i18n'
import SnowModel from './SnowModel'

const FIRST: SnowModelInfo = {answers: 0, days: 0, right: {yes: 0, of: 0}, weeks: [], missed: {one: 0, more: 0, most: null}, resorts: [],
    learned: [['fog', 0], ['refrozen', -1], ['warm', 1], ['newer', 1]], version: {id: 0, made: null, answers: 0}, next: null}
const show = (over: Partial<SnowModelInfo>, language = 'en') => {
    vi.stubGlobal('navigator', {language})
    render(<LangProvider><SnowModel info={{...FIRST, ...over}}/></LangProvider>)
    return screen.getByTestId('snow-model').textContent!
}
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('before the first answer says what it starts from', () => {
    const text = show({})
    expect(text).toContain('Nobody has said yet whether our prediction is right.')
    expect(text).toContain('Frozen again after thaw or rainharderAbove 0 °C nowsofterFog yesterdaynot sure yetSo far it knows this from the rules')
    expect(text).toContain('Version in usethe first one')
    expect(text).not.toContain('When it was wrong')
    expect(text).not.toContain('newer')
})
it('says how often it was right, how far off it was and what each resort changes', () => {
    const text = show({answers: 320, days: 17, right: {yes: 221, of: 312}, weeks: [{week: '2027-01-04', yes: 40, of: 68}], missed: {one: 78, more: 13, most: [1, 2]},
        resorts: [{name: 'Kitzsteinhorn', shift: -1.3, days: 12}, {name: 'Stuhleck', shift: 0.4, days: 5}, {name: 'Hochkar', shift: 0.1, days: 1}],
        version: {id: 3, made: '2027-01-14', answers: 300}, next: {seen: 7, of: 20}})
    for (const part of ['of 312 answers', 'Overall71%', 'Week of 4 Jan59% · 40/68', 'By one step78By more13Most often it said hard and it was perfect', 'Kitzsteinhorn12 daysharder',
        'Stuhleck5 daysa little softer', 'Hochkar1 dayhardly any yet', 'Different days17', '14 January 2027', 'Test of the next version7 of 20 answers']) expect(text).toContain(part)
    expect(text).not.toContain('So far it knows')
})
it('is in Hungarian too', () => {
    expect(show({right: {yes: 1, of: 1}, weeks: [{week: '2027-01-04', yes: 1, of: 1}]}, 'hu')).toContain('Hét: jan. 4.100% · 1/1')
})

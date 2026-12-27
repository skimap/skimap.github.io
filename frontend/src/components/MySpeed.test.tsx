import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import type {MySpeed} from '../day/pace'
import {MySpeedView} from './MySpeed'

afterEach(() => { vi.unstubAllGlobals() })
const speed: MySpeed = {on: true, days: 5, needed: 2, waiting: false, factors: [1, 1, 1, 1], kmh: [20.6, 22.4, 19.7, null]}
const html = (o: Partial<MySpeed> = {}, lang = 'en') => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider><MySpeedView speed={{...speed, ...o}} onTurn={() => {}}/></LangProvider>)
}

describe('your speed in Account', () => {
  it('shows the four speeds and what they are made from', () => {
    const h = html()
    for (const x of ['21 km/h', '22 km/h', '20 km/h', 'little data', 'From 5 of your ski days', 'Only you see this', 'aria-checked="true"']) expect(h).toContain(x)
    expect(html({}, 'hu')).toContain('5 síelős napodból')
  })
  it('says what is missing before the second day', () => {
    const h = html({days: 1, factors: null, kmh: null, waiting: true})
    expect(h).toContain('at least 2 ski days. So far: 1.')
    expect(h).toContain('within a few minutes')
    expect(h).not.toContain('km/h')
  })
  it('switched off, says that it is deleted', () => {
    const h = html({on: false, days: 0, factors: null, kmh: null})
    expect(h).toContain('aria-checked="false"')
    expect(h).toContain('deleted from the server')
  })
})

import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import type {MyUpload} from '../day/client'
import {DayFilters, DayTiles} from './DayTiles'

vi.mock('./useBackClose', () => ({useBackClose: vi.fn()}))
afterEach(() => { vi.unstubAllGlobals() })

const wrap = (el: React.ReactElement, lang = 'en') => {
  vi.stubGlobal('navigator', {language: lang})
  return renderToStaticMarkup(<LangProvider>{el}</LangProvider>)
}
const day = (o: Partial<MyUpload> = {}): MyUpload =>
  ({id: 'a', added: '2026-01-10', season: '2025-26', parts: 7, resort: 'Kaprun', km: 31.46, status: 'map', sketch: [[12.7, 47.2], [12.71, 47.19]], ...o})
const tiles = (days: MyUpload[], o: Record<string, unknown> = {}, lang = 'en') =>
  wrap(<DayTiles days={days} total={days.length} confirmId={null} menuId={null} onShow={() => {}} onMenu={() => {}} onHide={() => {}} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}} {...o}/>, lang)

describe('DayTiles', () => {
  it('a tile has the date, resort, descents and km, a sketch and a status pill', () => {
    const h = tiles([day()])
    expect(h).toContain('2026-01-10')
    expect(h).toContain('Kaprun')
    expect(h).toContain('7 descents · 31.5 km')
    expect(h).toContain('<svg')
    expect(h).toContain('data-testid="day-tile-pill"')
    expect(h).toContain('>On the map<')
  })
  it('the pill follows the status, in both languages', () => {
    expect(tiles([day({status: 'tonight'})])).toContain('>Tonight<')
    expect(tiles([day({status: 'hidden'})])).toContain('>Hidden<')
    expect(tiles([day({status: 'tonight'})], {}, 'hu')).toContain('>Ma este<')
  })
  it('one descent is not "1 descents"; no resort says Your ski day', () => {
    const h = tiles([day({parts: 1, resort: null})])
    expect(h).toContain('1 descent · 31.5 km')
    expect(h).toContain('Your ski day<')
  })
  it('no days at all: the empty state', () => {
    const h = tiles([], {total: 0})
    expect(h).toContain('Nothing added yet.')
    expect(h).not.toContain('data-testid="day-tile"')
  })
  it('days that the filters hide: a no-match line instead', () => {
    const h = tiles([], {total: 3})
    expect(h).toContain('No ski days match.')
  })
  it('every tile has a labelled menu button and its menu, shown for the open one', () => {
    const closed = tiles([day()])
    expect(closed).toContain('aria-label="More for this ski day"')
    expect(closed).not.toContain('role="menu"')
    const open = tiles([day()], {menuId: 'a'})
    expect(open).toContain('role="menu"')
    expect(open).toContain('Hide from map')
    expect(open).toContain('>Delete<')
  })
  it('a hidden day offers Show on map again', () => {
    expect(tiles([day({status: 'hidden'})], {menuId: 'a'})).toContain('Show on map again')
  })
  it('delete asks first, with the existing wording', () => {
    const h = tiles([day()], {confirmId: 'a'})
    expect(h).toContain('leaves the map after tonight')
    expect(h).toContain('Yes, delete')
  })
  it('a day that would not show says so', () => {
    expect(tiles([day()], {failedId: 'a'})).toContain('could not be shown')
  })
})

describe('DayFilters', () => {
  const f = {query: '', season: '', resort: '', status: 'all' as const, sort: 'new' as const}
  const counts = {all: 5, map: 3, tonight: 1, hidden: 1}
  const h = wrap(<DayFilters filter={f} counts={counts} seasons={['2025-26']} resorts={['Kaprun']} onChange={() => {}}/>)
  it('has search, season, resort and sort', () => {
    expect(h).toContain('type="search"')
    expect(h).toContain('All seasons')
    expect(h).toContain('2025-26')
    expect(h).toContain('All resorts')
    expect(h).toContain('Newest first')
    expect(h).toContain('Oldest first')
  })
  it('status chips carry their counts, the chosen one is pressed', () => {
    expect(h).toContain('All')
    for (const l of ['On the map', 'Tonight', 'Hidden']) expect(h).toContain(l)
    expect(h.match(/aria-pressed="true"/g)?.length).toBe(1)
    expect(h).toContain('>3<')
  })
  it('the chip row scrolls sideways on phones', () => {
    expect(h).toContain('overflow-x-auto')
  })
})

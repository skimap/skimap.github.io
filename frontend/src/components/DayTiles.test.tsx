import {afterEach, describe, expect, it, vi} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LangProvider} from '../i18n'
import type {MyUpload} from '../day/client'
import {DAY_GRID, DayFilters, DaysList, DayTiles} from './DayTiles'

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
  it('says "Not my skiing" in the menu, ticked and noted once chosen, and not with an older server', () => {
    const menu = {menuId: 'a', onMine: () => {}}
    expect(tiles([day()], menu)).not.toContain('Not my skiing')
    const own = tiles([day({mine: true})], menu)
    expect(own).toContain('role="menuitemcheckbox" aria-checked="false"')
    expect(own).not.toContain('day-tile-not-mine')
    const other = tiles([day({mine: false})], menu)
    expect(other).toContain('role="menuitemcheckbox" aria-checked="true"')
    expect(other).toContain('Not your skiing, so it does not count for your speed')
  })
  it('a tile has the date, resort, descents and km, a sketch and a status pill', () => {
    const h = tiles([day({added: '2026-12-24', date: '2026-01-10'})])
    expect(h).toContain('>10 January 2026<')
    expect(h).not.toContain('December')
    expect(h).toContain('Kaprun')
    expect(h).toContain('7 descents · 31.5 km')
    expect(h).toContain('<svg')
    expect(h).toContain('data-testid="day-tile-pill"')
    expect(h).toContain('>On the map<')
  })
  it('says Added when the server does not know the day of skiing', () => {
    expect(tiles([day()])).toContain('>Added 10 January 2026<')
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

describe('sizing to the window, not the screen', () => {
  it('the grid has two columns on a phone and fills by tile width from 640 px', () => {
    expect(DAY_GRID).toContain('grid-cols-2')
    expect(DAY_GRID).toContain('sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]')
    expect(DAY_GRID).not.toContain('min-[1100px]')
    expect(tiles([day()])).toContain(DAY_GRID)
  })
  it('the filter row wraps and its selects keep 120 px, so a label is not cut', () => {
    const h = wrap(<DayFilters filter={{query: '', season: '', resort: '', status: 'all', sort: 'new'}} counts={{all: 0, map: 0, tonight: 0, hidden: 0}} seasons={[]} resorts={[]} onChange={() => {}}/>)
    expect(h).toContain('flex-wrap')
    expect(h.match(/<select[^>]*min-w-\[120px\] flex-1/g)?.length).toBe(3)
    expect(h).not.toContain('sm:flex-row')
  })
  it('the menu opens with its first item ready for focus, and a tile menu button says it is expanded', () => {
    const h = tiles([day()], {menuId: 'a'})
    expect(h).toContain('aria-expanded="true"')
    expect(h).toContain('data-first-item')
  })
})

describe('DaysList', () => {
  const list = (days: MyUpload[]) =>
    wrap(<DaysList days={days} confirmId={null} menuId={null} onShow={() => {}} onMenu={() => {}} onHide={() => {}} onAsk={() => {}} onDelete={() => {}} onCancel={() => {}}/>)
  it('before the first day there is nothing to search: only the hint', () => {
    expect(list([])).not.toContain('data-testid="day-filters"')
    expect(list([])).toContain('Nothing added yet.')
  })
  const many = (n: number) => Array.from({length: n}, (_, i) => day({id: `d${i}`}))
  it('has the search once there are ten days: fewer fit on a few screens, and the filters would push them down', () => {
    expect(list(many(9))).not.toContain('data-testid="day-filters"')
    expect(list(many(10))).toContain('data-testid="day-filters"')
  })
})

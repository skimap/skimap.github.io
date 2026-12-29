import {describe, expect, it} from 'vitest'
import {
  cleanRows, clickSelect, filterCounts, filterRows, groupRows, isTypingTarget, moveSelection, pruneSelection, selectAllFiltered, seasonOf, selectRange, shortDate, trackName, visibleOrder, windowRows, flatten,
  type Row,
} from './listModel'

const mk = (id: string, o: Partial<Row> = {}): Row => ({
  id, source: 'day', label: `${id}.gpx`, resort: 'R', skier: null, date: '2026-01-05', state: 'unsorted', checked: false,
  edits: null, points: 10, parts: 1, hidden: false, added: null, changed: null, bbox: null, ...o,
})
const rows: Row[] = [
  mk('a'),
  mk('b', {warnings: ['jump']}),
  mk('c', {reported: true}),
  mk('d', {state: 'map', checked: true, official: true, source: 'archive'}),
  mk('e', {state: 'map', checked: false, date: '2025-02-01'}),
  mk('f', {state: 'bin'}),
  mk('g', {state: 'map', checked: true, hidden: true, date: null}),
  mk('h', {source: 'archive', checked: false, state: 'unsorted'}),
  mk('i', {source: 'archive', state: 'bin'}),
]

describe('filters', () => {
  it('counts every chip over the same rows and leaves out the bin', () => {
    expect(filterCounts(rows)).toEqual({new: 5, reported: 1, warnings: 1, approved: 2, official: 1, all: 7})
  })
  it('filters rows by chip', () => {
    expect(filterRows(rows, 'new', '').map(r => r.id)).toEqual(['a', 'b', 'c', 'e', 'h'])
    expect(filterRows(rows, 'reported', '').map(r => r.id)).toEqual(['c'])
    expect(filterRows(rows, 'warnings', '').map(r => r.id)).toEqual(['b'])
    expect(filterRows(rows, 'approved', '').map(r => r.id)).toEqual(['d', 'g'])
    expect(filterRows(rows, 'official', '').map(r => r.id)).toEqual(['d'])
    expect(filterRows(rows, 'all', '')).toHaveLength(7)
  })
  it('searches the file name and the date, ignoring case and accents', () => {
    const r = [mk('x', {label: 'Sölden/Tag 1.gpx', date: '2026-03-04'}), mk('y', {label: 'other.gpx', date: '2025-12-24'})]
    expect(filterRows(r, 'all', 'solden').map(x => x.id)).toEqual(['x'])
    expect(filterRows(r, 'all', 'TAG 1').map(x => x.id)).toEqual(['x'])
    expect(filterRows(r, 'all', '2025-12').map(x => x.id)).toEqual(['y'])
    expect(filterRows(r, 'all', '  ').map(x => x.id)).toEqual(['x', 'y'])
  })
  it('searches inside the chip, not across it', () => {
    expect(filterRows(rows, 'reported', 'a.gpx')).toEqual([])
  })
})

describe('groups', () => {
  it('puts a date in its winter season', () => {
    expect(seasonOf('2026-01-05')).toBe('2025/26')
    expect(seasonOf('2025-11-30')).toBe('2025/26')
    expect(seasonOf('2025-06-30')).toBe('2024/25')
    expect(seasonOf('2025-07-01')).toBe('2025/26')
    expect(seasonOf(null)).toBeNull()
  })
  it('orders seasons and days newest first and undated last', () => {
    const g = groupRows([mk('1', {date: '2024-12-01'}), mk('2', {date: '2026-02-01'}), mk('3', {date: null}),
      mk('4', {date: '2026-02-03'}), mk('5', {date: '2025-03-01'}), mk('6', {date: '2026-02-01'})])
    expect(g.map(x => x.key)).toEqual(['d:2026-02-03', 'd:2026-02-01', 'd:2025-03-01', 'd:2024-12-01', 'd:'])
    expect(g.map(x => x.season)).toEqual(['2025/26', '2025/26', '2024/25', '2024/25', null])
    expect(g[1].rows.map(r => r.id)).toEqual(['2', '6'])
    expect(g.every(x => !x.collapsed)).toBe(true)
  })
  it('flattens with a season header once and hides the rows of a collapsed group', () => {
    const g = groupRows([mk('1', {date: '2026-02-03'}), mk('2', {date: '2026-02-01'}), mk('3', {date: '2025-02-01'})])
    const flat = flatten(g, new Set(['d:2026-02-03']))
    expect(flat.map(i => i.kind === 'row' ? i.row.id : i.key)).toEqual(
      ['s:2025/26', 'd:2026-02-03', 'd:2026-02-01', '2', 's:2024/25', 'd:2025-02-01', '3'])
    expect(flatten(g, new Set(['s:2025/26'])).map(i => i.key)).toEqual(['s:2025/26', 's:2024/25', 'd:2025-02-01', 'row:3'])
    expect(visibleOrder(flat)).toEqual(['2', '3'])
  })
})

describe('selection', () => {
  const order = ['a', 'b', 'c', 'd', 'e']
  it('selects the range in visible order, either direction', () => {
    expect([...selectRange(order, 'b', 'd', new Set(['z']), 'replace')]).toEqual(['b', 'c', 'd'])
    expect([...selectRange(order, 'd', 'b', new Set(), 'replace')].sort()).toEqual(['b', 'c', 'd'])
  })
  it('adds a range to what is selected', () => {
    expect([...selectRange(order, 'a', 'b', new Set(['e']), 'add')].sort()).toEqual(['a', 'b', 'e'])
  })
  it('toggles one row', () => {
    expect([...selectRange(order, 'a', 'c', new Set(['a', 'c']), 'toggle')]).toEqual(['a'])
    expect([...selectRange(order, 'a', 'c', new Set(['a']), 'toggle')].sort()).toEqual(['a', 'c'])
  })
  it('falls back to the one row when the anchor is not visible', () => {
    expect([...selectRange(order, 'gone', 'c', new Set(), 'replace')]).toEqual(['c'])
    expect([...selectRange(order, null, 'c', new Set(), 'replace')]).toEqual(['c'])
  })
  it('maps a click to the selection and the new current row', () => {
    const none = {shift: false, toggle: false}
    expect(clickSelect(order, 'a', 'c', new Set(['a']), none)).toEqual({ids: new Set(['c']), current: 'c', anchor: 'c'})
    expect(clickSelect(order, 'a', 'c', new Set(['a']), {shift: true, toggle: false})).toEqual({ids: new Set(['a', 'b', 'c']), current: 'a', anchor: 'a'})
    expect(clickSelect(order, 'a', 'c', new Set(['a', 'e']), {shift: true, toggle: true}).ids).toEqual(new Set(['a', 'b', 'c', 'e']))
    expect(clickSelect(order, 'a', 'c', new Set(['a']), {shift: false, toggle: true})).toEqual({ids: new Set(['a', 'c']), current: 'c', anchor: 'c'})
    expect(clickSelect(order, 'a', 'a', new Set(['a']), {shift: false, toggle: true})).toEqual({ids: new Set(), current: null, anchor: null})
  })
})

describe('keyboard selection', () => {
  const order = ['a', 'b', 'c', 'd']
  it('grows the range from a fixed anchor with repeated shift+down', () => {
    const one = moveSelection(order, 'a', 'a', 1, true)!
    expect([...one.ids]).toEqual(['a', 'b'])
    const two = moveSelection(order, one.anchor, one.current, 1, true)!
    expect([...two.ids]).toEqual(['a', 'b', 'c'])
    expect(two).toMatchObject({anchor: 'a', current: 'c'})
    const back = moveSelection(order, two.anchor, two.current, -1, true)!
    expect([...back.ids]).toEqual(['a', 'b'])
  })
  it('starts the next shift+arrow range from a row clicked after a keyboard range', () => {
    const one = moveSelection(order, 'a', 'a', 1, true)!
    const two = moveSelection(order, one.anchor, one.current, 1, true)!
    expect([...two.ids]).toEqual(['a', 'b', 'c'])
    const click = clickSelect(order, two.current, 'c', two.ids, {shift: false, toggle: false})
    const next = moveSelection(order, click.anchor, click.current, 1, true)!
    expect([...next.ids]).toEqual(['c', 'd'])
  })
  it('moves a single selection without shift and clamps at the ends', () => {
    expect(moveSelection(order, 'b', 'b', 1, false)).toEqual({ids: new Set(['c']), anchor: 'c', current: 'c'})
    expect(moveSelection(order, 'd', 'd', 1, false)!.current).toBe('d')
    expect(moveSelection(order, null, null, 1, false)!.current).toBe('a')
    expect(moveSelection(order, null, null, -1, false)!.current).toBe('d')
    expect(moveSelection([], null, null, 1, false)).toBeNull()
  })
})
describe('select all filtered', () => {
  it('selects exactly the filtered rows and keeps the current one only if it is among them', () => {
    const f = [mk('a'), mk('b')]
    expect(selectAllFiltered(f, 'b')).toEqual({ids: new Set(['a', 'b']), current: 'b'})
    expect(selectAllFiltered(f, 'z')).toEqual({ids: new Set(['a', 'b']), current: null})
  })
})
describe('typing targets', () => {
  it('knows when a key was typed into a field', () => {
    expect(isTypingTarget({tagName: 'INPUT'})).toBe(true)
    expect(isTypingTarget({tagName: 'TEXTAREA'})).toBe(true)
    expect(isTypingTarget({tagName: 'DIV', isContentEditable: true})).toBe(true)
    expect(isTypingTarget({tagName: 'INPUT', type: 'search'})).toBe(true)
    expect(isTypingTarget({tagName: 'INPUT', type: 'checkbox'})).toBe(false)
    expect(isTypingTarget({tagName: 'INPUT', type: 'radio'})).toBe(false)
    expect(isTypingTarget({tagName: 'SELECT'})).toBe(true)
    expect(isTypingTarget({tagName: 'BUTTON'})).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})

describe('windowRows', () => {
  const flat = Array.from({length: 1000}, (_, i) => ({kind: 'row' as const, key: `row:${i}`, row: mk(String(i))}))
  it('renders at most viewport/32 + 20 rows of 1000', () => {
    for (const top of [0, 320, 9600, 31_040, 31_360]) {
      const w = windowRows(flat, top, 640)
      expect(w.end - w.start).toBeLessThanOrEqual(640 / 32 + 20)
      expect(w.padTop).toBe(w.start * 32)
      expect(w.padBottom).toBe((1000 - w.end) * 32)
    }
  })
  it('stays inside the list when scrolled past the end or with no rows', () => {
    expect(windowRows(flat, 1e9, 640)).toMatchObject({end: 1000, padBottom: 0})
    expect(windowRows([], 0, 640)).toEqual({start: 0, end: 0, padTop: 0, padBottom: 0})
  })
  it('still covers an unaligned viewport', () => {
    const w = windowRows(flat, 1001, 650)
    expect(w.start * 32).toBeLessThanOrEqual(1001)
    expect(w.end * 32).toBeGreaterThanOrEqual(1651)
  })
})

describe('cleanRows', () => {
  const r = (id: string, p: Partial<Row> = {}) => ({id, source: 'day', state: 'map', checked: false, hidden: false, warnings: [], edits: null, ...p}) as unknown as Row
  it('keeps a new file with no warnings, report or edits', () => {
    expect(cleanRows([r('a')]).map(x => x.id)).toEqual(['a'])
  })
  it('leaves out each disqualifier', () => {
    const rows = [
      r('warn', {warnings: ['jump']}), r('rep', {reported: true}), r('ed', {edits: {keep: [1, 5], cuts: []}}),
      r('cut', {edits: {keep: null, cuts: [[1, 2]]}}), r('ok', {checked: true}), r('bin', {state: 'bin'}),
    ]
    expect(cleanRows(rows)).toEqual([])
  })
  it('treats missing warnings and empty edits as clean', () => {
    expect(cleanRows([r('a', {warnings: undefined, edits: {keep: null, cuts: []}})]).map(x => x.id)).toEqual(['a'])
  })
})

describe('pruneSelection', () => {
  it('keeps only the selected files the chip and the search still show', () => {
    const all = new Set(['a', 'b', 'c', 'e'])
    expect([...pruneSelection(rows, all, 'warnings', '')]).toEqual(['b'])
    expect([...pruneSelection(rows, all, 'new', 'a.gpx')]).toEqual(['a'])
    expect([...pruneSelection(rows, all, 'new', '')].sort()).toEqual(['a', 'b', 'c', 'e'])
  })
  it('drops ids that are no longer rows, and returns the same set when nothing changes', () => {
    expect([...pruneSelection(rows, new Set(['a', 'zzz']), 'all', '')]).toEqual(['a'])
    const same = new Set(['a'])
    expect(pruneSelection(rows, same, 'new', '')).toBe(same)
  })
})
describe('whose ski day', () => {
  const day = mk('day-1', {label: null, person: {id: '4f2a1c', name: 'Árvai Anna'}})
  it('is its name, and an archive file keeps its own', () => {
    expect(trackName(day, k => k)).toBe('Árvai Anna')
    expect(trackName(mk('x', {source: 'archive', label: 'dir/x.gpx'}), k => k)).toBe('x.gpx')
  })
  it('is found by name and by the end of the id', () => {
    for (const q of ['arvai', '4F2A']) expect(filterRows([day, ...rows], 'all', q).map(r => r.id)).toEqual(['day-1'])
  })
})
it('writes a date short, with the year only when it is not from the last months', () => {
  const now = new Date('2026-12-29T12:00:00')
  expect(shortDate('2026-12-27', 'hu', now)).toBe('dec. 27.')
  expect(shortDate('2026-12-27', 'en', now)).toBe('27 Dec')
  expect(shortDate('2025-02-08', 'hu', now)).toBe('2025. febr. 8.')
  expect(shortDate('2025-02-08', 'en', now)).toBe('8 Feb 2025')
  expect(shortDate(null, 'hu', now)).toBeNull(); expect(shortDate('x', 'hu', now)).toBeNull()
})

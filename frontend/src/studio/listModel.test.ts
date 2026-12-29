import {describe, expect, it} from 'vitest'
import {
  cleanRows, clickSelect, filterCounts, filterRows, flatten, groupFiles, isTypingTarget, moveSelection, needsLook, offsetsOf, pruneSelection, selectAllFiltered, selectRange, shortDate, trackName, visibleOrder, windowRows,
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
  it('splits the files into waiting and done, and leaves out the bin', () => {
    expect(filterRows(rows, 'todo', '').map(r => r.id)).toEqual(['a', 'b', 'c', 'e', 'h'])
    expect(filterRows(rows, 'done', '').map(r => r.id)).toEqual(['d', 'g'])
    expect(filterRows(rows, 'all', '')).toHaveLength(7)
    expect(filterCounts(rows)).toEqual({todo: 5, done: 2, all: 7})
  })
  it('a hidden file is done, and one with an open report waits whatever was decided about it before', () => {
    const r = [mk('hid', {hidden: true}), mk('ok-rep', {checked: true, reported: true}), mk('hid-rep', {hidden: true, reported: true})]
    expect(filterRows(r, 'todo', '').map(x => x.id)).toEqual(['ok-rep', 'hid-rep'])
    expect(filterRows(r, 'done', '').map(x => x.id)).toEqual(['hid'])
  })
  it('keeps the files that are being worked on, but never a binned one or one the search hides', () => {
    expect(filterRows(rows, 'todo', '', new Set(['d', 'f'])).map(r => r.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'h'])
    expect(filterRows(rows, 'todo', 'a.gpx', new Set(['d'])).map(r => r.id)).toEqual(['a'])
  })
  it('searches the file name and the date, ignoring case and accents', () => {
    const r = [mk('x', {label: 'Sölden/Tag 1.gpx', date: '2026-03-04'}), mk('y', {label: 'other.gpx', date: '2025-12-24'})]
    expect(filterRows(r, 'all', 'solden').map(x => x.id)).toEqual(['x'])
    expect(filterRows(r, 'all', 'TAG 1').map(x => x.id)).toEqual(['x'])
    expect(filterRows(r, 'all', '2025-12').map(x => x.id)).toEqual(['y'])
    expect(filterRows(r, 'all', '  ').map(x => x.id)).toEqual(['x', 'y'])
  })
  it('searches inside the chip, not across it', () => {
    expect(filterRows(rows, 'done', 'a.gpx')).toEqual([])
  })
})

describe('groups', () => {
  const list = [mk('1', {date: '2024-12-01'}), mk('2', {date: '2026-02-01'}), mk('3', {date: null}), mk('4', {date: '2026-02-03', warnings: ['fast']}), mk('5', {date: '2026-02-01', reported: true})]
  it('puts what needs a look first, then what has nothing wrong, newest day first and undated last', () => {
    const g = groupFiles(list, 'todo')
    expect(g.map(x => [x.kind, x.rows.map(r => r.id)])).toEqual([['look', ['4', '5']], ['clean', ['2', '1', '3']]])
    expect(groupFiles([mk('1')], 'todo').map(x => x.kind)).toEqual(['clean'])
  })
  it('groups the other filters by day', () => {
    const g = groupFiles(list, 'all')
    expect(g.map(x => [x.kind, x.label, x.rows.map(r => r.id)])).toEqual([
      ['day', '2026-02-03', ['4']], ['day', '2026-02-01', ['2', '5']], ['day', '2024-12-01', ['1']], ['day', null, ['3']]])
  })
  it('lists a header before the rows of each group', () => {
    const flat = flatten(groupFiles(list, 'todo'))
    expect(flat.map(i => i.kind === 'row' ? i.row.id : i.key)).toEqual(['look', '4', '5', 'clean', '2', '1', '3'])
    expect(visibleOrder(flat)).toEqual(['4', '5', '2', '1', '3'])
  })
  it('a warning, a report and a trim ask for a look; the trim of a file is no reason once it is taken back', () => {
    expect([mk('a'), mk('b', {warnings: ['jump']}), mk('c', {reported: true}), mk('d', {edits: {keep: [1, 5], cuts: []}}), mk('e', {edits: {keep: null, cuts: []}})].map(needsLook))
      .toEqual([false, true, true, true, false])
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
  it('ticks the open file too when another one is added to it, and only it when it is clicked itself', () => {
    const add = {shift: false, toggle: true}
    expect(clickSelect(order, 'a', 'c', new Set(), add).ids).toEqual(new Set(['a', 'c']))
    expect(clickSelect(order, 'a', 'a', new Set(), add).ids).toEqual(new Set(['a']))
    expect(clickSelect(order, null, 'c', new Set(), add).ids).toEqual(new Set(['c']))
    expect(clickSelect(order, 'gone', 'c', new Set(), add).ids).toEqual(new Set(['c']))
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
  // Heights as in the list: a header of 40, then rows of 54 with every tenth one taller.
  const heights = Array.from({length: 1000}, (_, i) => i === 0 ? 40 : i % 10 === 0 ? 74 : 54)
  const offsets = offsetsOf(heights)
  it('adds the heights up', () => {
    expect(offsetsOf([40, 54, 74])).toEqual([0, 40, 94, 168]); expect(offsetsOf([])).toEqual([0])
  })
  it('covers the viewport, with few rows beyond it', () => {
    for (const top of [0, 1, 39, 40, 5000, 30_001, offsets[1000] - 640]) {
      const w = windowRows(offsets, top, 640)
      expect(offsets[w.start]).toBeLessThanOrEqual(top); expect(offsets[w.end]).toBeGreaterThanOrEqual(Math.min(top + 640, offsets[1000]))
      expect(w.end - w.start).toBeLessThanOrEqual(640 / 40 + 14)
      expect(w.padTop).toBe(offsets[w.start]); expect(w.padBottom).toBe(offsets[1000] - offsets[w.end])
    }
  })
  it('stays inside the list when scrolled past the end or with no rows', () => {
    expect(windowRows(offsets, 1e9, 640)).toMatchObject({end: 1000, padBottom: 0})
    expect(windowRows([0], 0, 640)).toEqual({start: 0, end: 0, padTop: 0, padBottom: 0})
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
      r('cut', {edits: {keep: null, cuts: [[1, 2]]}}), r('ok', {checked: true}), r('bin', {state: 'bin'}), r('hid', {hidden: true}),
    ]
    expect(cleanRows(rows)).toEqual([])
  })
  it('treats missing warnings and empty edits as clean', () => {
    expect(cleanRows([r('a', {warnings: undefined, edits: {keep: null, cuts: []}})]).map(x => x.id)).toEqual(['a'])
  })
})

describe('pruneSelection', () => {
  it('keeps only the selected files the chip and the search still show', () => {
    const all = new Set(['a', 'b', 'd', 'e'])
    expect([...pruneSelection(rows, all, 'done', '')]).toEqual(['d'])
    expect([...pruneSelection(rows, all, 'todo', 'a.gpx')]).toEqual(['a'])
    expect([...pruneSelection(rows, all, 'todo', '')]).toEqual(['a', 'b', 'e'])
    expect(pruneSelection(rows, all, 'todo', '', new Set(['d']))).toBe(all)
  })
  it('drops ids that are no longer rows, and returns the same set when nothing changes', () => {
    expect([...pruneSelection(rows, new Set(['a', 'zzz']), 'all', '')]).toEqual(['a'])
    const same = new Set(['a'])
    expect(pruneSelection(rows, same, 'todo', '')).toBe(same)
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

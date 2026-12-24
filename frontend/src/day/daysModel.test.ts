import {describe, expect, it} from 'vitest'
import type {MyUpload} from './client'
import {dayCounts, dayLabel, dayText, filterDays, resortsOf, seasonsOf, type DayFilter} from './daysModel'

const d = (id: string, added: string, o: Partial<MyUpload> = {}): MyUpload =>
  ({id, added, season: '2025-26', parts: 3, resort: 'Kaprun', km: 12.3, status: 'map', sketch: [], ...o})

const days = [
  d('a', '2026-01-10'),
  d('b', '2026-02-02', {resort: 'Zell am See', status: 'tonight'}),
  d('c', '2025-03-05', {season: '2024-25', status: 'hidden'}),
  d('e', '2026-02-02', {resort: null, status: 'map'}),
]
const all: DayFilter = {query: '', season: '', resort: '', status: 'all', sort: 'new'}
const ids = (f: Partial<DayFilter>) => filterDays(days, {...all, ...f}).map(x => x.id)

describe('filterDays', () => {
  it('all, newest first, ties keep the later row first', () => {
    expect(ids({})).toEqual(['e', 'b', 'a', 'c'])
  })
  it('oldest first', () => {
    expect(ids({sort: 'old'})).toEqual(['c', 'a', 'b', 'e'])
  })
  it('each status', () => {
    expect(ids({status: 'map'})).toEqual(['e', 'a'])
    expect(ids({status: 'tonight'})).toEqual(['b'])
    expect(ids({status: 'hidden'})).toEqual(['c'])
  })
  it('season and resort', () => {
    expect(ids({season: '2024-25'})).toEqual(['c'])
    expect(ids({resort: 'Zell am See'})).toEqual(['b'])
  })
  it('query matches resort and date, ignoring case', () => {
    expect(ids({query: 'zell'})).toEqual(['b'])
    expect(ids({query: ' KAPRUN '})).toEqual(['a', 'c'])
    expect(ids({query: '2026-01'})).toEqual(['a'])
    expect(ids({query: 'nothing'})).toEqual([])
  })
  it('goes by the day of skiing, not the day of adding, where the server knows it', () => {
    const mixed = [d('late', '2026-12-24', {date: '2025-02-14'}), d('early', '2026-12-01', {date: '2026-01-10'}), d('old', '2025-12-05')]
    expect(filterDays(mixed, all).map(x => x.id)).toEqual(['early', 'old', 'late'])
    expect(filterDays(mixed, {...all, sort: 'old'}).map(x => x.id)).toEqual(['late', 'old', 'early'])
    for (const query of ['2025-02', '14 february', 'február 14'])
      expect(filterDays(mixed, {...all, query}).map(x => x.id), query).toEqual(['late'])
    expect(filterDays(mixed, {...all, query: '2026-12-24'})).toEqual([])
  })
  it('does not change its input', () => {
    const copy = days.map(x => x.id)
    filterDays(days, {...all, sort: 'old'})
    expect(days.map(x => x.id)).toEqual(copy)
  })
})

describe('dayText and dayLabel', () => {
  it('write the day of skiing out, in the person\'s language', () => {
    expect(dayText(d('a', '2026-12-24', {date: '2025-02-14'}), 'en')).toBe('14 February 2025')
    expect(dayText(d('a', '2026-12-24', {date: '2025-02-14'}), 'hu')).toBe('2025. február 14.')
    expect(dayLabel(d('a', '2026-12-24', {date: '2025-02-14'}), 'en')).toBe('14 February 2025 · Kaprun')
  })
  it('say Added when only the day of adding is known, so nobody takes it for the day of skiing', () => {
    expect(dayText(d('a', '2026-12-24'), 'en')).toBe('Added 24 December 2026')
    expect(dayText(d('a', '2026-12-24', {date: null}), 'hu')).toBe('Hozzáadva: 2026. december 24.')
    expect(dayLabel(d('a', '2026-12-24', {resort: null}), 'en')).toBe('Added 24 December 2026')
  })
})

describe('dayCounts, seasonsOf, resortsOf', () => {
  it('counts every status and the total', () => {
    expect(dayCounts(days)).toEqual({all: 4, map: 2, tonight: 1, hidden: 1})
    expect(dayCounts([])).toEqual({all: 0, map: 0, tonight: 0, hidden: 0})
  })
  it('seasons newest first, resorts sorted, no blanks or repeats', () => {
    expect(seasonsOf(days)).toEqual(['2025-26', '2024-25'])
    expect(resortsOf(days)).toEqual(['Kaprun', 'Zell am See'])
  })
})

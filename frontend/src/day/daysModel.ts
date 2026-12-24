// Filtering and ordering the person's own days (the tiles of "Your ski days"). Pure, so it is tested without a screen.
import {format, STRINGS, type Lang} from '../i18n'
import {formatDate} from '../map/descents'
import type {DayStatus, MyUpload} from './client'

export type StatusFilter = 'all' | DayStatus
export interface DayFilter {
  /** Matches the resort, the date (as 2025-02-14 and written out) and the season, ignoring case. */
  query: string
  /** '' is every season. */
  season: string
  /** '' is every resort. */
  resort: string
  status: StatusFilter
  sort: 'new' | 'old'
}
export const NO_FILTER: DayFilter = {query: '', season: '', resort: '', status: 'all', sort: 'new'}

type Dated = Pick<MyUpload, 'added' | 'date'>
/** The day of skiing, or of adding while the server does not know it. */
const dateOf = (d: Dated) => d.date ?? d.added

const matches = (d: MyUpload, f: DayFilter, status: boolean): boolean => {
  if (f.season && d.season !== f.season) return false
  if (f.resort && d.resort !== f.resort) return false
  if (status && f.status !== 'all' && d.status !== f.status) return false
  const q = f.query.trim().toLowerCase()
  return !q || [d.resort ?? '', dateOf(d), formatDate(dateOf(d), 'hu') ?? '', formatDate(dateOf(d), 'en') ?? '', d.season].some(x => x.toLowerCase().includes(q))
}

/** The days that pass the filter, newest or oldest first. The server lists oldest first, so among days of one date the later row is newer. */
export function filterDays(days: MyUpload[], f: DayFilter): MyUpload[] {
  const rows = days.map((d, i) => ({d, i})).filter(r => matches(r.d, f, true))
  const sign = f.sort === 'new' ? -1 : 1
  rows.sort((a, b) => sign * (dateOf(a.d) < dateOf(b.d) ? -1 : dateOf(a.d) > dateOf(b.d) ? 1 : a.i - b.i))
  return rows.map(r => r.d)
}

/** How many days each status chip stands for (All counts every day given). */
export function dayCounts(days: MyUpload[]): Record<StatusFilter, number> {
  const c: Record<StatusFilter, number> = {all: days.length, map: 0, tonight: 0, hidden: 0}
  for (const d of days) c[d.status]++
  return c
}

/** Counts for the chips: the days that pass everything but the status chip itself. */
export function chipCounts(days: MyUpload[], f: DayFilter): Record<StatusFilter, number> {
  return dayCounts(days.filter(d => matches(d, f, false)))
}

/** The seasons present, newest first. */
export const seasonsOf = (days: MyUpload[]): string[] =>
  [...new Set(days.map(d => d.season))].filter(Boolean).sort().reverse()

/** The resorts present, in alphabetical order. */
export const resortsOf = (days: MyUpload[]): string[] =>
  [...new Set(days.map(d => d.resort).filter((r): r is string => !!r))].sort((a, b) => a.localeCompare(b))

/** The date of a day, written out. Where only the day of adding is known the words say so, or it reads as the day of skiing. */
export function dayText(d: Dated, lang: Lang): string {
  if (d.date) return formatDate(d.date, lang) ?? d.date
  return format(STRINGS[lang]['day.addedOn'], {date: formatDate(d.added, lang) ?? d.added})
}

/** What the map calls a day it shows. */
export const dayLabel = (d: Dated & {resort: string | null}, lang: Lang) => [dayText(d, lang), d.resort].filter(Boolean).join(' · ')

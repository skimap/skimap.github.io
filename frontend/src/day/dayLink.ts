// The addresses a "your day is on the map" notification opens: ./?day=<id> and ./?days=1.
import type {Lang} from '../i18n'
import {myUploads} from './client'
import {dayLabel} from './daysModel'

export type DayLink = {kind: 'day'; id: string} | {kind: 'days'}

export function readDayLink(search: string): DayLink | null {
  const q = new URLSearchParams(search)
  const id = q.get('day')
  if (id) return {kind: 'day', id}
  return q.get('days') === '1' ? {kind: 'days'} : null
}

/** 'list' is a failed read: the list of days says so itself. */
export type FoundDay = {kind: 'show'; id: string; label: string} | {kind: 'gone'} | {kind: 'signIn'} | {kind: 'list'}

export async function findDay(id: string, token: string, lang: Lang): Promise<FoundDay> {
  const r = await myUploads(token)
  if (!r.ok) return {kind: r.status === 401 ? 'signIn' : 'list'}
  const day = r.data.uploads.find(u => u.id === id)
  return day ? {kind: 'show', id, label: dayLabel(day, lang)} : {kind: 'gone'}
}

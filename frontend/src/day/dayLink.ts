// The addresses that open the ski days: a "your day is on the map" notification's ./?day=<id> and ./?days=1,
// ./?add=1, the one to give people who may add a day, and ./?add=shared, where files from Android's Share menu wait.
import type {Lang} from '../i18n'
import {myUploads} from './client'
import {dayLabel} from './daysModel'

export type DayLink = {kind: 'day'; id: string} | {kind: 'days'} | {kind: 'add'; shared?: true}

/** What people are asked to open in posts, and what "Copy link" copies. */
export const ADD_DAY_URL = 'https://siterkep.hu/?add=1'

export function readDayLink(search: string): DayLink | null {
  const q = new URLSearchParams(search)
  const id = q.get('day')
  if (id) return {kind: 'day', id}
  if (q.get('days') === '1') return {kind: 'days'}
  if (q.get('add') === 'shared') return {kind: 'add', shared: true}
  return q.get('add') === '1' ? {kind: 'add'} : null
}

/** 'list' is a failed read: the list of days says so itself. */
export type FoundDay = {kind: 'show'; id: string; label: string} | {kind: 'gone'} | {kind: 'signIn'} | {kind: 'list'}

export async function findDay(id: string, token: string, lang: Lang): Promise<FoundDay> {
  const r = await myUploads(token)
  if (!r.ok) return {kind: r.status === 401 ? 'signIn' : 'list'}
  const day = r.data.uploads.find(u => u.id === id)
  return day ? {kind: 'show', id, label: dayLabel(day, lang)} : {kind: 'gone'}
}

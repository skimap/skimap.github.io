// Adding several days at once: the pure part. One list item per picked file; the runner and the list UI build on this.
import {cleanDay, type CleanResult, type OnSlope, type ResortList, type Seg} from './clean'
import type {DayResult, UploadOk} from './client'
import {afterRead, rejectCode, type RejectCode} from './dayState'
import {dayOk} from './dayDate'
import {domParser, MAX_BYTES, parseGpx, type XmlParser} from './gpx'
import {asGpx} from './recording'
import {loadSlopes} from './slopes'
import {nearestResort, onlyResortNear, summarize, type DaySummary} from './summary'

export const MAX_BATCH = 100
/** A 503 busy is tried again this many times (after 5 s each) before the file counts as failed. */
const MAX_BUSY_TRIES = 3
const BUSY_WAIT_S = 5

export type BatchStatus = 'ready' | 'left_out' | 'sending' | 'added' | 'duplicate' | 'failed' | 'limit'

export interface BatchItem {
  key: string
  name: string
  /** the GPX to send; null once added or left out, so the bytes are not kept */
  file: File | null
  /** the file as it was picked, when that was not GPX: the one this phone remembers */
  picked?: File
  status: BatchStatus
  code: RejectCode | null
  summary: DaySummary | null
  parts: number | null
  tries: number
  /** the track's own first timestamp as YYYY-MM-DD (UTC), when it has one */
  date?: string | null
  /** the date the person set instead, as the field holds it ('' while it is being typed) */
  day?: string
  /** added, but the server did not take the date the person set */
  dateLost?: boolean
  /** a failure that sending again cannot mend (the server turned the file away) */
  final?: boolean
}

let seq = 0
const base = (file: File): BatchItem =>
  ({key: `${Date.now().toString(36)}-${++seq}`, name: file.name, file: null, status: 'left_out', code: null, summary: null, parts: null, tries: 0})

/** `file` is what goes to the server: the picked file, or the GPX made from it. */
export type Read = {ok: true; file: File; result: CleanResult; summary: DaySummary; date: string | null} | {ok: false; code: RejectCode}

/** The day of the earliest timestamp in the track, YYYY-MM-DD in UTC; null when there is none. */
export function firstDate(segments: Seg[]): string | null {
  let first = Infinity
  for (const s of segments) for (const p of s) if (p[3] < first) first = p[3]
  return Number.isFinite(first) ? new Date(first * 1000).toISOString().slice(0, 10) : null
}

/** Read one picked file: FIT to GPX, size, UTF-8, GPX, clean, summary. Never throws. The single-file sheet and the batch share it.
 *  `centres` are the resort centres the server cleans with (day/resorts.json); without them the map's own list stands in.
 *  `slopes` tells which of the day's ends is at a lift or on a slope. */
export async function readDay(picked: File, resorts: Record<string, [number, number]>, parse: XmlParser = domParser, centres?: ResortList,
  slopes: (segments: Seg[]) => Promise<OnSlope | null> = loadSlopes): Promise<Read> {
  try {
    const file = await asGpx(picked)
    if (file.size > MAX_BYTES) return {ok: false, code: 'too_large'}
    const buf = await file.arrayBuffer()
    let text: string
    try { text = new TextDecoder('utf-8', {fatal: true}).decode(buf) } catch { return {ok: false, code: 'not_gpx'} }
    const segments = parseGpx(text, parse)
    const result = cleanDay(segments, centres ?? Object.entries(resorts).map(([name, [lat, lon]]) => [name, lat, lon]), await slopes(segments))
    const resort = nearestResort(result, resorts) ?? onlyResortNear(result, centres ?? [])
    return {ok: true, file, result, summary: summarize(result, resort), date: firstDate(segments)}
  } catch (err) {
    const v = afterRead({err})
    return {ok: false, code: v.kind === 'rejected' ? v.code : 'not_gpx'}
  }
}

/** A picked file as a list item: ready to send, or left out with the reason. */
export async function checkFile(file: File, resorts: Record<string, [number, number]>, parse: XmlParser = domParser, centres?: ResortList): Promise<BatchItem> {
  const item = base(file)
  const r = await readDay(file, resorts, parse, centres)
  return r.ok ? {...item, file: r.file, ...(r.file !== file && {picked: file}), status: 'ready', summary: r.summary, date: r.date} : {...item, code: r.code}
}

/** Index of the first item still to send, or -1. */
export const nextToSend = (items: BatchItem[]): number => items.findIndex(i => i.status === 'ready')

const put = (items: BatchItem[], i: number, next: Partial<BatchItem>): BatchItem[] =>
  items.map((it, k) => k === i ? {...it, ...next} : it)

/** The date a day goes out with. */
export const dayOf = (it: BatchItem): string | null => it.day ?? it.date ?? null

/** A day still to send has a date that cannot be right: nothing is sent until the person corrects it. */
export const anyBadDay = (items: BatchItem[], today: string): boolean =>
  items.some(it => { const day = dayOf(it); return it.status === 'ready' && day !== null && !dayOk(day, today) })

/** The person corrects the date of a day that is still waiting. */
export const setItemDay = (items: BatchItem[], i: number, day: string): BatchItem[] =>
  items[i]?.status === 'ready' ? put(items, i, {day}) : items

export type BatchStop = 'limit' | 'sign_in' | 'offline' | 'full'
export interface BatchStep { items: BatchItem[]; stop: BatchStop | null; retryInS: number | null }

/** A file the phone remembers adding: listed as already on the map, never sent. */
export const knownItem = (file: File): BatchItem => ({...base(file), status: 'duplicate', code: 'duplicate'})

const corrected = (it: BatchItem) => it.day !== undefined && it.day !== (it.date ?? null)

/** The list after the upload of item i answered. */
export function afterBatchUpload(items: BatchItem[], i: number, r: DayResult<UploadOk>): BatchStep {
  const same = {stop: null, retryInS: null}
  if (r.ok) return {...same, items: put(items, i, {status: 'added', parts: r.data.parts, file: null, dateLost: corrected(items[i]) && r.data.date !== items[i].day})}
  if (r.status === 401) return {...same, items: put(items, i, {status: 'ready'}), stop: 'sign_in'}
  if (r.status === 409 && r.code === 'duplicate') return {...same, items: put(items, i, {status: 'duplicate', code: 'duplicate', file: null})}
  if (r.status === 429) {
    return {...same, stop: 'limit', items: items.map((it, k) =>
      k === i || it.status === 'ready' ? {...it, status: 'limit' as const, code: 'upload_limit' as const, file: null} : it)}
  }
  if (r.status === 503 && r.code === 'busy') {
    if (items[i].tries < MAX_BUSY_TRIES) return {...same, items: put(items, i, {status: 'ready', tries: items[i].tries + 1}), retryInS: BUSY_WAIT_S}
    return {...same, items: put(items, i, {status: 'failed', code: null})}
  }
  if (r.status === 503 && r.code === 'full') {
    return {...same, stop: 'full', items: items.map((it, k) =>
      k === i || it.status === 'ready' ? {...it, status: 'limit' as const, code: 'full' as const, file: null} : it)}
  }
  // No answer, or the server itself failed: nothing is lost, the file waits for the next Add.
  if (r.status === 'offline' || r.status >= 500) return {...same, items: put(items, i, {status: 'ready'}), stop: 'offline'}
  // The server turned this file away: sending it again would only spend an attempt.
  return {...same, items: put(items, i, {status: 'failed', code: r.code ? rejectCode(r.code) : null, final: true})}
}

/** A failed item goes back to ready, with its tries counted afresh. */
export const retryItem = (items: BatchItem[], i: number): BatchItem[] =>
  items[i]?.status === 'failed' && !items[i].final ? put(items, i, {status: 'ready', tries: 0, code: null}) : items

export interface BatchCounts { added: number; duplicate: number; leftOut: number; failed: number; limit: number; ready: number }

/** One count per outcome; an item being sent still counts as ready, so the counts sum to the length. */
export function batchCounts(items: BatchItem[]): BatchCounts {
  const c: BatchCounts = {added: 0, duplicate: 0, leftOut: 0, failed: 0, limit: 0, ready: 0}
  for (const it of items) {
    switch (it.status) {
      case 'added': c.added++; break
      case 'duplicate': c.duplicate++; break
      case 'left_out': c.leftOut++; break
      case 'failed': c.failed++; break
      case 'limit': c.limit++; break
      default: c.ready++
    }
  }
  return c
}

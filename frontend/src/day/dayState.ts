// What the day sheet does with each outcome, as pure functions so every path is testable without a DOM.
import {CleanError, type CleanResult} from './clean'
import type {DayResult, UploadOk} from './client'
import {GpxError} from './gpx'
import type {DaySummary} from './summary'

export const REJECT_CODES = ['no_skiing', 'too_many_parts', 'too_long', 'not_gpx', 'no_height', 'doctype', 'too_large', 'upload_limit', 'full', 'sign_in', 'duplicate'] as const
export type RejectCode = typeof REJECT_CODES[number]

/** Reader codes that have no message of their own say the nearest thing that is true. */
const ALIAS: Record<string, RejectCode> = {too_many_points: 'too_large', too_many_segments: 'too_many_parts', bad_point: 'no_height', no_time: 'not_gpx'}

export function rejectCode(code: string): RejectCode | null {
  if ((REJECT_CODES as readonly string[]).includes(code)) return code as RejectCode
  return ALIAS[code] ?? null
}

export type PreviewView = {
  kind: 'preview'
  /** the GPX to send */
  file: File
  /** the file as it was picked, when that was not GPX */
  picked?: File
  result: CleanResult; summary: DaySummary
  sending: boolean
  /** the upload ended offline: it may or may not have arrived */
  unconfirmed: boolean
  /** the server failed in a way we have no message for: nothing was added */
  serverError: boolean
  /** the date of the ski day as the field holds it: the file's, or what the person set */
  day: string
  /** the date read from the times in the file */
  detected: string | null
}
export type DayView =
  | {kind: 'pick'}
  | {kind: 'checking'}
  | PreviewView
  /** `dateLost`: the person corrected the date and the server did not take it */
  | {kind: 'done'; parts: number; dateLost?: boolean}
  | {kind: 'rejected'; code: RejectCode}
  | {kind: 'error'}

/** What a failed delete or link shows: it did not happen, or the session is gone. */
export type ActionError = 'delete' | 'hide' | 'account' | 'sign_in' | 'link' | 'staff' | 'google_taken' | 'unsupported' | 'fresh' | 'last_sign_in' | 'passkey' | 'others' | null

/** After reading and cleaning a file went wrong. */
export function afterRead({err}: {err: unknown}): DayView {
  const code = err instanceof GpxError || err instanceof CleanError ? rejectCode(err.code) : null
  return code ? {kind: 'rejected', code} : {kind: 'error'}
}

export interface UploadOutcome { view: DayView; refresh: boolean; clearToken: boolean; needSignIn: boolean }

/** The sheet's next view after an upload answered. */
export function afterUpload(sent: PreviewView, r: DayResult<UploadOk>): UploadOutcome {
  const rest = {refresh: false, clearToken: false, needSignIn: false}
  if (r.ok) return {...rest, view: {kind: 'done', parts: r.data.parts, dateLost: sent.day !== sent.detected && r.data.date !== sent.day}, refresh: true}
  const back = {...sent, sending: false, unconfirmed: false, serverError: false}
  // It may have arrived: say so, look at the list, let the person decide.
  if (r.status === 'offline') return {...rest, view: {...back, unconfirmed: true}, refresh: true}
  if (r.status === 401) return {...rest, view: back, clearToken: true, needSignIn: true}
  const code = r.status === 429 ? 'upload_limit' : r.code ? rejectCode(r.code) : null
  if (code) return {...rest, view: {kind: 'rejected', code}}
  return {...rest, view: {...back, serverError: true}}
}

export interface ActionOutcome { actionError: ActionError; clearToken: boolean; refresh: boolean }

type Plain = DayResult<void>

export function afterDelete(r: Plain): ActionOutcome {
  if (r.ok || r.status === 404) return {actionError: null, clearToken: false, refresh: true}
  if (r.status === 401) return {actionError: 'sign_in', clearToken: true, refresh: false}
  return {actionError: 'delete', clearToken: false, refresh: false}
}

/** Hiding a day from the map, or showing it again: the list is read again either way it went. */
export function afterHide(r: DayResult<unknown>): ActionOutcome {
  if (r.ok) return {actionError: null, clearToken: false, refresh: true}
  if (r.status === 401) return {actionError: 'sign_in', clearToken: true, refresh: false}
  return {actionError: 'hide', clearToken: false, refresh: false}
}

export function afterAccountDelete(r: Plain): ActionOutcome {
  if (r.ok) return {actionError: null, clearToken: true, refresh: false}
  if (r.status === 401) return {actionError: 'sign_in', clearToken: true, refresh: false}
  return {actionError: 'account', clearToken: false, refresh: false}
}

/** One action at a time: the flag is set synchronously, so a second tap in the same tick does nothing. */
export function createGuard() {
  let busy = false
  return {
    async run(fn: () => Promise<void>): Promise<boolean> {
      if (busy) return false
      busy = true
      try { await fn() } finally { busy = false }
      return true
    },
  }
}

/** Whether the component is mounted, and which pick is the latest. mount() must run in the effect body, so
 * StrictMode's mount, cleanup, mount leaves it alive. */
export function createLife() {
  let alive = false
  let run = 0
  return {
    mount() { alive = true },
    unmount() { alive = false; run++ },
    alive: () => alive,
    begin: () => ++run,
    current: (n: number) => alive && run === n,
    invalidate() { run++ },
  }
}

/** What closing the sheet (X, Cancel, Esc, Back, drag) does: ask before throwing a previewed day away. */
export function closeAction(view: DayView, o: {batch: boolean; asking: boolean}): 'close' | 'ask' | 'keep' {
  if (o.asking) return 'keep'
  if (view.kind === 'preview' && !view.sending && !o.batch) return 'ask'
  return 'close'
}

// Adding several days at once: the runner. It lives outside React, so closing the sheet does not stop a batch
// and reopening it shows where the batch is. One request at a time; the list rules are in batch.ts.
import {getToken, setToken} from './auth'
import type {ResortList} from './clean'
import type {XmlParser} from './gpx'
import {afterBatchUpload, anyBadDay, checkFile, dayOf, knownItem, MAX_BATCH, nextToSend, retryItem, setItemDay, type BatchItem, type BatchStop} from './batch'
import {upload, type DayResult, type UploadOk} from './client'
import {localToday} from './dayDate'
import {holdPage} from '../offline/openWork'
import {rememberSent, wasSent} from './sentMemory'

export interface BatchSnapshot {
  items: BatchItem[]
  /** more than 100 files were picked and only the first 100 are taken */
  cut: boolean
  /** the picked files are still being read */
  checking: boolean
  /** a file is being sent, or files are being read */
  running: boolean
  stop: BatchStop | null
  /** the batch itself asked the person to sign in (not a sign-out they chose): only then may it go on by itself */
  asked: boolean
}

export interface BatchDeps {
  upload: (file: Blob, token: string, day?: string) => Promise<DayResult<UploadOk>>
  sleep: (seconds: number) => Promise<void>
  check: (file: File, resorts: Record<string, [number, number]>, parse?: XmlParser, centres?: ResortList) => Promise<BatchItem>
  /** a 401: this token is no good any more (called only while it is still the stored one) */
  clearToken: () => void
  /** the token stored now */
  getToken: () => string | null
  /** files this account already put on the map */
  remembered: {has: (account: string | null, file: File) => boolean; add: (account: string | null, file: File) => void}
}

/** The sheet carries a batch on by itself only after a sign-in the batch asked for, with a token, while it is open. */
export const shouldAutoResume = (s: BatchSnapshot | null, token: string | null, open: boolean): boolean =>
  !!s && s.stop === 'sign_in' && s.asked && token !== null && open && !s.running

/** Files are going out: leaving the page now would drop the rest. */
export const isSending = (s: BatchSnapshot | null): boolean => !!s && s.running && !s.checking

/** A batch just stopped running with something on the map: the list of your days is out of date. */
export const refreshAfter = (prev: BatchSnapshot | null, next: BatchSnapshot | null): boolean =>
  !!prev && prev.running && !!next && !next.running && next.items.some(i => i.status === 'added' || i.status === 'duplicate')

export function createBatchRun(deps: BatchDeps) {
  let snap: BatchSnapshot | null = null
  let account: string | null = null
  const listeners = new Set<() => void>()
  const set = (next: BatchSnapshot | null) => { snap = next; listeners.forEach(l => l()) }
  const patch = (p: Partial<BatchSnapshot>) => { if (snap) set({...snap, ...p}) }

  /** Send every ready item, one at a time, until none is left or something stops the batch. */
  async function drive(token: string | null): Promise<void> {
    if (!snap) return
    // A date that cannot be right is corrected first, and then the person taps Add again.
    if (anyBadDay(snap.items, localToday())) { patch({running: false, checking: false, stop: null}); return }
    if (!token) { patch({running: false, checking: false, stop: 'sign_in', asked: true}); return }
    patch({running: true, stop: null})
    for (;;) {
      if (deps.getToken() !== token) { patch({stop: 'sign_in', asked: false}); break } // signed out or another account: nothing more with this token
      const s = snap
      const i = nextToSend(s.items)
      if (i < 0) break
      const file = s.items[i].file
      if (!file) break
      patch({items: s.items.map((it, k) => k === i ? {...it, status: 'sending' as const} : it)})
      const step = afterBatchUpload(snap.items, i, await deps.upload(file, token, dayOf(s.items[i]) ?? undefined))
      patch({items: step.items, stop: step.stop})
      if (step.items[i].status === 'added' || step.items[i].status === 'duplicate') deps.remembered.add(account, s.items[i].picked ?? file)
      if (step.stop === 'sign_in') {
        const mine = deps.getToken() === token
        if (mine) deps.clearToken()
        patch({asked: mine})
      }
      if (step.stop) break
      if (step.retryInS) await deps.sleep(step.retryInS)
    }
    patch({running: false})
  }

  return {
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
    getSnapshot: () => snap,
    /** Read the picked files (the first 100) and list them as ready; nothing is sent until resume. Ignored while a batch runs.
     *  Files this account already added are listed as already on the map, unread. */
    async start(files: File[], resorts: Record<string, [number, number]>, accountId: string | null = null, centres?: ResortList): Promise<void> {
      if (snap?.running) return
      account = accountId
      set({items: [], cut: files.length > MAX_BATCH, checking: true, running: true, stop: null, asked: false})
      for (const f of files.slice(0, MAX_BATCH)) {
        const item = deps.remembered.has(account, f) ? knownItem(f) : await deps.check(f, resorts, undefined, centres)
        patch({items: [...snap!.items, item]})
      }
      patch({checking: false, running: false})
    },
    /** Send the ready files, from the first unsent one: the Add tap, or a token back after sign-in. */
    async resume(token: string | null, accountId?: string | null): Promise<void> {
      if (!snap || snap.running || snap.checking) return
      if (accountId) account = accountId // an account not known yet (me() pending after a sign-in) keeps the batch's own
      await drive(token)
    },
    /** The person tapped "Sign in to go on": the batch may then carry on by itself once a token is back. */
    askSignIn() { if (snap?.stop === 'sign_in' && !snap.asked) patch({asked: true}) },
    /** The person corrects the date of a day that is not sent yet. */
    setDay(i: number, day: string) { if (snap && !snap.running) patch({items: setItemDay(snap.items, i, day)}) },
    /** Send a failed file again. */
    async retry(i: number, token: string | null): Promise<void> {
      if (!snap) return
      patch({items: retryItem(snap.items, i)})
      if (!snap.running) await drive(token)
    },
    /** Forget the batch. Only when nothing is running. */
    clear(): boolean {
      if (snap?.running) return false
      set(null)
      return true
    },
  }
}

export const batchRun = createBatchRun({
  upload, sleep: s => new Promise(r => setTimeout(r, s * 1000)), check: checkFile,
  clearToken: () => setToken(null), getToken,
  remembered: {has: wasSent, add: rememberSent},
})

// An app update must not reload the page while files are read or sent.
batchRun.subscribe(() => holdPage('days', !!batchRun.getSnapshot()?.running))

// Closing the page while files are going out drops the rest of the batch: ask first.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', e => { if (isSending(batchRun.getSnapshot())) { e.preventDefault(); e.returnValue = '' } })
}

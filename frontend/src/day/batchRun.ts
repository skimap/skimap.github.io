// Adding several days at once: the runner. It lives outside React, so closing the sheet does not stop a batch
// and reopening it shows where the batch is. One request at a time; the list rules are in batch.ts.
import {setToken} from './auth'
import {afterBatchUpload, checkFile, MAX_BATCH, nextToSend, retryItem, type BatchItem} from './batch'
import {upload, type DayResult, type UploadOk} from './client'

export interface BatchSnapshot {
  items: BatchItem[]
  /** more than 100 files were picked and only the first 100 are taken */
  cut: boolean
  /** the picked files are still being read */
  checking: boolean
  /** a file is being sent, or files are being read */
  running: boolean
  stop: 'limit' | 'sign_in' | null
}

export interface BatchDeps {
  upload: (file: Blob, token: string) => Promise<DayResult<UploadOk>>
  sleep: (seconds: number) => Promise<void>
  check: (file: File, resorts: Record<string, [number, number]>) => Promise<BatchItem>
  /** a 401: the token is no good any more */
  clearToken: () => void
}

export function createBatchRun(deps: BatchDeps) {
  let snap: BatchSnapshot | null = null
  const listeners = new Set<() => void>()
  const set = (next: BatchSnapshot | null) => { snap = next; listeners.forEach(l => l()) }
  const patch = (p: Partial<BatchSnapshot>) => { if (snap) set({...snap, ...p}) }

  /** Send every ready item, one at a time, until none is left or something stops the batch. */
  async function drive(token: string | null): Promise<void> {
    if (!snap) return
    if (!token) { patch({running: false, checking: false, stop: 'sign_in'}); return }
    patch({running: true, stop: null})
    for (;;) {
      const s = snap
      const i = nextToSend(s.items)
      if (i < 0) break
      const file = s.items[i].file
      if (!file) break
      patch({items: s.items.map((it, k) => k === i ? {...it, status: 'sending' as const} : it)})
      const step = afterBatchUpload(snap.items, i, await deps.upload(file, token))
      patch({items: step.items, stop: step.stop})
      if (step.stop === 'sign_in') deps.clearToken()
      if (step.stop) break
      if (step.retryInS) await deps.sleep(step.retryInS)
    }
    patch({running: false})
  }

  return {
    subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
    getSnapshot: () => snap,
    /** Read the picked files (the first 100) and list them as ready; nothing is sent until resume. Ignored while a batch runs. */
    async start(files: File[], resorts: Record<string, [number, number]>): Promise<void> {
      if (snap?.running) return
      set({items: [], cut: files.length > MAX_BATCH, checking: true, running: true, stop: null})
      for (const f of files.slice(0, MAX_BATCH)) {
        const item = await deps.check(f, resorts)
        patch({items: [...snap!.items, item]})
      }
      patch({checking: false, running: false})
    },
    /** Send the ready files, from the first unsent one: the Add tap, or a token back after sign-in. */
    async resume(token: string | null): Promise<void> {
      if (!snap || snap.running || snap.checking) return
      await drive(token)
    },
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

export const batchRun = createBatchRun({upload, sleep: s => new Promise(r => setTimeout(r, s * 1000)), check: checkFile, clearToken: () => setToken(null)})

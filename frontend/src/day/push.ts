// Upload notifications for the owner: a Web Push subscription whose endpoint the day server keeps.
import {addPush, pushKey, removePush} from './client'
import {b64url} from './auth'
import {ownerOf} from './owner'

export type PushSupport = 'ok' | 'unsupported' | 'install'

interface Nav { userAgent: string; standalone?: boolean; maxTouchPoints?: number; serviceWorker?: unknown }

const isIos = (n: Nav) => /iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && (n.maxTouchPoints ?? 0) > 1)

/** 'install' means an iPhone or iPad in a Safari tab: push only exists once the site is on the Home Screen. */
export function pushSupport(nav: Nav, win: object): PushSupport {
  if (isIos(nav)) {
    const w = win as {matchMedia?: (q: string) => {matches: boolean}}
    const standalone = nav.standalone === true || w.matchMedia?.('(display-mode: standalone)').matches === true
    if (!standalone) return 'install'
  }
  return 'PushManager' in win && 'Notification' in win ? 'ok' : 'unsupported'
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  try { return await navigator.serviceWorker?.getRegistration() } catch { return undefined }
}

export async function pushOn(): Promise<boolean> {
  try {
    const reg = await registration()
    return !!reg && (await reg.pushManager.getSubscription()) !== null
  } catch { return false }
}

export async function enablePush(token: string): Promise<'on' | 'denied' | 'failed'> {
  try {
    if (await Notification.requestPermission() !== 'granted') return 'denied'
    const reg = await registration()
    const key = await pushKey(token)
    if (!reg || !key.ok) return 'failed'
    const sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: new Uint8Array(b64url.decode(key.data.key))})
    const sent = await addPush(sub.endpoint, token)
    if (!sent.ok) { await sub.unsubscribe().catch(() => {}); return 'failed' }
    return 'on'
  } catch { return 'failed' }
}

/** Best effort on the server; the phone's own subscription is always dropped. */
export async function disablePush(token: string): Promise<void> {
  try {
    const sub = await (await registration())?.pushManager.getSubscription()
    if (!sub) return
    await removePush(sub.endpoint, token)
    await sub.unsubscribe()
  } catch { /* nothing to undo */ }
}

/** The switch is on: tell the server this phone's endpoint again (it is idempotent), in case the server lost it. */
export async function resyncPush(token: string): Promise<void> {
  try {
    const sub = await (await registration())?.pushManager.getSubscription()
    if (sub) await addPush(sub.endpoint, token)
  } catch { /* the next visit tries again */ }
}

/** Signing out of an owner's session takes this device off the notifications (best effort). */
export async function pushOffOnSignOut(token: string): Promise<void> {
  if (ownerOf(token)) await disablePush(token)
}

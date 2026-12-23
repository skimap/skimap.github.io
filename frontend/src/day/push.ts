// Push notifications (the owner's upload news, and anyone's "your day is on the map"). A browser has one
// subscription for both; the day server keeps a switch for each, and the subscription ends when both are off.
import {addDayPush, addPush, pushKey, pushUses, removeDayPush, removePush, type PushUse} from './client'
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

const API = {owner: {add: addPush, remove: removePush}, day: {add: addDayPush, remove: removeDayPush}}

// The owner switch is also remembered here, so a server that lost the address can be told it again (resyncPush).
const OWNER_KEY = 'skimap.push.owner'
function remembered(): boolean {
  try { return localStorage.getItem(OWNER_KEY) === '1' } catch { return false }
}
function remember(on: boolean): void {
  try {
    if (on) localStorage.setItem(OWNER_KEY, '1')
    else localStorage.removeItem(OWNER_KEY)
  } catch { /* private mode */ }
}

async function subscription(): Promise<PushSubscription | null> {
  try { return await (await registration())?.pushManager.getSubscription() ?? null } catch { return null }
}

/** null when the server did not say. */
async function usesOf(sub: PushSubscription, token: string): Promise<PushUse[] | null> {
  const r = await pushUses(sub.endpoint, token)
  return r.ok && Array.isArray(r.data?.uses) ? r.data.uses : null
}

/** Keeps the subscription unless the server says nothing else wants it. */
async function unsubscribeIfUnused(sub: PushSubscription, token: string): Promise<void> {
  if ((await usesOf(sub, token))?.length === 0) await sub.unsubscribe()
}

/** Whether this switch is on for this device. */
export async function pushOn(token: string, use: PushUse): Promise<boolean> {
  const sub = await subscription()
  if (!sub) return false
  const uses = await usesOf(sub, token)
  const on = uses?.includes(use) ?? false
  if (use !== 'owner') return on
  if (on) remember(true)
  return on || remembered()
}

export type DayPushState = 'hidden' | 'install' | 'off' | 'on'

/** What to show for "tell me when my day is on the map": nothing where push cannot work. */
export async function dayPushState(token: string, nav: Nav, win: object): Promise<DayPushState> {
  const support = pushSupport(nav, win)
  if (support !== 'ok') return support === 'install' ? 'install' : 'hidden'
  if (await pushOn(token, 'day')) return 'on'
  const key = await pushKey(token)
  return !key.ok && key.code === 'no_push' ? 'hidden' : 'off'
}

/** Asks for the permission, so call it from a tap. */
export async function enablePush(token: string, use: PushUse): Promise<'on' | 'denied' | 'failed'> {
  try {
    if (await Notification.requestPermission() !== 'granted') return 'denied'
    const reg = await registration()
    const key = await pushKey(token)
    if (!reg || !key.ok) return 'failed'
    const had = await reg.pushManager.getSubscription()
    const sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: new Uint8Array(b64url.decode(key.data.key))})
    const sent = await API[use].add(sub.endpoint, token)
    if (!sent.ok) {
      if (!had) await sub.unsubscribe().catch(() => {}) // one that was there serves the other use
      return 'failed'
    }
    if (use === 'owner') remember(true)
    return 'on'
  } catch { return 'failed' }
}

/** False when the server could not be told, so the switch is still on. */
export async function disablePush(token: string, use: PushUse): Promise<boolean> {
  try {
    const sub = await subscription()
    if (sub) {
      if (!(await API[use].remove(sub.endpoint, token)).ok) return false
      await unsubscribeIfUnused(sub, token)
    }
    if (use === 'owner') remember(false)
    return true
  } catch { return false }
}

/** The owner switch is on: tell the server this phone's endpoint again (it is idempotent), in case the server lost it. */
export async function resyncPush(token: string): Promise<void> {
  try {
    const sub = await subscription()
    if (sub) await addPush(sub.endpoint, token)
  } catch { /* the next visit tries again */ }
}

/** Signing out takes this device off both kinds of notification (best effort; needs the token still valid). */
export async function pushOffOnSignOut(token: string): Promise<void> {
  try {
    remember(false)
    const sub = await subscription()
    if (!sub) return
    await removeDayPush(sub.endpoint, token)
    if (ownerOf(token)) await removePush(sub.endpoint, token)
    await unsubscribeIfUnused(sub, token)
  } catch { /* nothing to undo */ }
}

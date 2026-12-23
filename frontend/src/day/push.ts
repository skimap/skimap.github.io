// Push notifications (the owner's upload news, and anyone's "your day is on the map"). A browser has one
// subscription for both; the day server keeps a switch for each, and the subscription ends when both are off, or at sign-out.
import {addDayPush, addPush, pushKey, pushUses, removeDayPush, removePush, type PushUse} from './client'
import {b64url} from './auth'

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

/** 'old': the server from before the day switch (404), where push is the owners' only. null: it did not say. */
async function usesOf(endpoint: string, token: string): Promise<PushUse[] | 'old' | null> {
  const r = await pushUses(endpoint, token)
  if (r.ok) return Array.isArray(r.data?.uses) ? r.data.uses : null
  return r.status === 404 ? 'old' : null
}

/** Keeps the subscription unless the server says nothing else wants it. */
async function unsubscribeIfUnused(sub: PushSubscription, token: string): Promise<void> {
  const uses = await usesOf(sub.endpoint, token)
  if (uses === 'old' || uses?.length === 0) await sub.unsubscribe()
}

/** Whether this switch is on for this device; null when the server did not say. */
export async function pushOn(token: string, use: PushUse): Promise<boolean | null> {
  const sub = await subscription()
  if (!sub) return false
  const uses = await usesOf(sub.endpoint, token)
  if (uses === 'old') return use === 'owner' // there the subscription itself was the owner's switch
  if (use !== 'owner') return uses ? uses.includes('day') : null
  if (uses?.includes('owner')) { remember(true); return true }
  return remembered() ? true : uses ? false : null
}

// No device has this address: a phone without a subscription asks it only whether the server knows the route.
const NO_DEVICE = 'https://fcm.googleapis.com/none'
// The sessions whose server was seen to keep the day switch, so that a tap on the offer asks for the permission
// at once: after a request a browser may no longer count it as a tap.
const keepsDays = new Set<string>()

/** Whether the day switch can be offered at all, and then whether it is on; null when it cannot. */
async function daySwitch(token: string): Promise<boolean | null> {
  if (!(await pushKey(token)).ok) return null // also the server from before, which gives the key to owners only
  const sub = await subscription()
  const uses = await usesOf(sub?.endpoint ?? NO_DEVICE, token)
  if (!Array.isArray(uses)) return null
  keepsDays.add(token)
  return !!sub && uses.includes('day')
}

export type DayPushState = 'hidden' | 'install' | 'off' | 'on'

/** What to show for "tell me when my day is on the map": nothing where push cannot work. */
export async function dayPushState(token: string, nav: Nav, win: object): Promise<DayPushState> {
  const support = pushSupport(nav, win)
  if (support === 'unsupported') return 'hidden'
  const on = await daySwitch(token)
  if (on === null) return 'hidden'
  return support === 'install' ? 'install' : on ? 'on' : 'off'
}

/** Asks for the permission, so call it from a tap. */
export async function enablePush(token: string, use: PushUse): Promise<'on' | 'denied' | 'failed'> {
  try {
    if (use === 'day' && !keepsDays.has(token) && await daySwitch(token) === null) return 'failed'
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

/** Whether the owner switch is on; where it is, the server is told this phone again. */
export async function ownerPushOn(token: string): Promise<boolean | null> {
  const on = await pushOn(token, 'owner')
  if (on) void resyncPush(token)
  return on
}

/** Signing out always ends this device's subscription: a signed-out phone must get nothing, also when the
 *  server cannot be told (it drops the dead address at its next send). Needs the token still valid. */
export async function pushOffOnSignOut(token: string): Promise<void> {
  try {
    remember(false)
    const sub = await subscription()
    if (!sub) return
    // Both, without knowing who this is: the server refuses the team's one to anyone else.
    await Promise.all([removeDayPush(sub.endpoint, token), removePush(sub.endpoint, token)])
    await sub.unsubscribe()
  } catch { /* nothing to undo */ }
}

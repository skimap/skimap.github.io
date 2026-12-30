import type {LatLon, Mode} from './graph'
import {BREAKS, MAX_AVOIDED, MAX_STOPS, type AvoidKind, type Avoided} from './ways'
import {format} from '../i18n'

export interface PinLink { kind: 'pin'; at: LatLon; label: string | null; time: string | null }
export interface RouteLink { kind: 'route'; from: LatLon; to: LatLon; mode: Mode; noLifts: boolean; /** Prefers sunny slopes. */ sunny?: true; stops?: LatLon[]; /** Minutes of break at each stop; absent without breaks. */ pauses?: number[]; avoided?: Avoided[] }
export type SharedLink = PinLink | RouteLink

const MODES: readonly Mode[] = ['fastest', 'blue', 'red']
const MAX_LABEL = 60
const AVOID_KINDS: Record<string, AvoidKind> = {s: 'slope', l: 'lift', r: 'run'}

function parseLatLon(s: string | null): LatLon | null {
  if (!s) return null
  const parts = s.split(',')
  if (parts.length !== 2 || parts.some(p => p.trim() === '')) return null
  const lat = Number(parts[0]), lon = Number(parts[1])
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null
  return [lat, lon]
}

const present = <T>(x: T | null): x is T => x !== null

/** "47.1,12.1;47.2,12.2", and "45;0" for the breaks: a stop that cannot be read is left out with its break, a break that
 *  cannot be chosen in the app is none. */
function parseStops(via: string | null, breaks: string | null): {stops?: LatLon[]; pauses?: number[]} {
  const minutes = (breaks ?? '').split(';').map(Number)
  const all = (via ?? '').split(';').map((s, i) => ({at: parseLatLon(s), pause: BREAKS.find(b => b === minutes[i]) ?? 0}))
    .filter((s): s is {at: LatLon; pause: number} => s.at !== null).slice(0, MAX_STOPS)
  return {...(all.length ? {stops: all.map(s => s.at)} : {}), ...(all.some(s => s.pause) ? {pauses: all.map(s => s.pause)} : {})}
}

/** "47.1,12.1,l;47.2,12.2,s", with the first letter of a kind; r for a whole slope ("run"). */
const parseAvoided = (s: string | null): Avoided[] => (s ?? '').split(';').map((one): Avoided | null => {
  const m = /^(.*),([slr])$/.exec(one), at = m && parseLatLon(m[1])
  return at ? {at, kind: AVOID_KINDS[m[2]]} : null
}).filter(present).slice(0, MAX_AVOIDED)

const fmt = (p: LatLon) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`

function parseTime(s: string | null): string | null {
  const m = s && /^(\d{2}):(\d{2})$/.exec(s)
  if (!m) return null
  return Number(m[1]) <= 23 && Number(m[2]) <= 59 ? s : null
}

/** Reads a shared pin or route from location.search; null when absent or invalid. */
export function parseShared(search: string): SharedLink | null {
  const q = new URLSearchParams(search)
  if (q.has('pin')) {
    const at = parseLatLon(q.get('pin'))
    if (!at) return null
    // Plain text only: callers must render the label as text, never as HTML.
    const label = (q.get('label') ?? '').slice(0, MAX_LABEL)
    return {kind: 'pin', at, label: label === '' ? null : label, time: parseTime(q.get('at'))}
  }
  if (q.has('from') || q.has('to')) {
    const from = parseLatLon(q.get('from')), to = parseLatLon(q.get('to'))
    const raw = q.get('mode')
    // links made before "no lifts" became a flag carry mode=nolifts, which then allowed any grade
    const old = raw === 'nolifts'
    const mode = old ? 'fastest' : raw as Mode | null
    if (!from || !to || !mode || !MODES.includes(mode)) return null
    const avoided = parseAvoided(q.get('avoid'))
    return {kind: 'route', from, to, mode, noLifts: old || q.get('nolifts') === '1', ...(q.get('sun') === '1' ? {sunny: true as const} : {}),
      ...parseStops(q.get('via'), q.get('break')), ...(avoided.length ? {avoided} : {})}
  }
  return null
}

/** base = origin + pathname; hash is appended unchanged. */
export function sharedUrl(base: string, link: SharedLink, hash: string): string {
  const q = new URLSearchParams()
  if (link.kind === 'pin') {
    q.set('pin', fmt(link.at))
    if (link.label) q.set('label', link.label.slice(0, MAX_LABEL))
    if (link.time) q.set('at', link.time)
  } else {
    q.set('from', fmt(link.from))
    q.set('to', fmt(link.to))
    q.set('mode', link.mode)
    if (link.noLifts) q.set('nolifts', '1')
    if (link.sunny) q.set('sun', '1')
    if (link.stops?.length) q.set('via', link.stops.map(fmt).join(';'))
    if (link.pauses?.some(m => m > 0)) q.set('break', link.pauses.join(';'))
    if (link.avoided?.length) q.set('avoid', link.avoided.map(a => `${fmt(a.at)},${a.kind[0]}`).join(';'))
  }
  return `${base}?${q.toString()}${hash}`
}

export function shareText(link: SharedLink, t: (k: string) => string): string {
  if (link.kind === 'route') return t('share.route')
  const label = link.label ?? t('share.pinDefault')
  const body = link.time ? format(t('share.pinAt'), {label, time: link.time}) : label
  return `${body} — siterkep.hu`
}

export async function shareLink(url: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({url, text})
      return 'shared'
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'failed'
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch {
    return 'failed'
  }
}

/** Drops the query from the address bar, keeping the hash. */
export function clearShared(): void {
  history.replaceState(history.state, '', location.pathname + location.hash)
}

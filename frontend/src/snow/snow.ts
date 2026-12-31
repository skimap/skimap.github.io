// What the snow is like on a slope: the day server's prediction, and what people there say about it (day/snow.py).
import {dayRequest, type DayResult} from '../day/client'

/** 0 icy, 1 hard, 2 perfect, 3 heavy, 4 slushy. */
export type SnowPoint = 0 | 1 | 2 | 3 | 4
export interface SnowPlace {
  /** The tapped point. */
  at: [number, number]
  /** The official run's id, or the recorded section's where there is none. */
  run: string
  /** The compass direction the slope falls to, where it is known. */
  aspect: number | null
  /** Percent. */
  slope: number | null
}
/** `point`: the prediction; `people`: another point that enough skiers agree on; `last`: the latest answer. Times in seconds. */
export interface SnowCard {
  point: SnowPoint
  people: {point: SnowPoint; n: number; at: number} | null
  last: {point: SnowPoint; at: number} | null
}
/** An answer of this phone. `shown`: what the card said when it asked. */
export interface SnowAnswer {
  place: SnowPlace
  shown: SnowPoint
  by: 'model' | 'people'
  point: SnowPoint
  /** When, in ms. */
  at: number
  /** A random text, new for every slope: with it the server knows a changed answer, and not the phone. */
  phone: string
  sent: boolean
}

/** As PEOPLE_S and OLDEST_S in day/snow.py; 'snow.thanks' names the hours. */
export const COUNTS_MS = 3 * 3600_000
const OLDEST_MS = 48 * 3600_000
/** A card opened again shortly after is not asked for again. */
const FRESH_MS = 5 * 60_000
/** A new area takes our weather server some seconds. */
const TIMEOUT_MS = 40_000
export const NEAR_M = 1000
const KEY = 'skimap.snow'

export const isPoint = (v: unknown): v is SnowPoint => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 4

function read(now: number): SnowAnswer[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return (Array.isArray(kept) ? kept as SnowAnswer[] : []).filter(a => isPoint(a?.point) && isPoint(a.shown) && typeof a.place?.run === 'string'
      && now - a.at < (a.sent ? COUNTS_MS : OLDEST_MS))
  } catch { return [] }
}
function write(all: SnowAnswer[]) {
  try { if (all.length) localStorage.setItem(KEY, JSON.stringify(all)); else localStorage.removeItem(KEY) } catch { /* private mode */ }
}

const counts = (a: SnowAnswer, run: string, now: number) => a.place.run === run && now - a.at < COUNTS_MS
/** What this phone said about the slope in the last hours. */
export const myAnswer = (run: string, now = Date.now()): SnowAnswer | null => read(now).find(a => counts(a, run, now)) ?? null

const random = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('')

/** Keeps the answer on the phone until flushSnow has brought it to the server. A second one replaces the first, and is
 *  still an answer to what the card said at first. */
export function keepAnswer(place: SnowPlace, shown: SnowPoint, by: SnowAnswer['by'], point: SnowPoint, now = Date.now()): SnowAnswer {
  const all = read(now), before = all.find(a => counts(a, place.run, now))
  const next: SnowAnswer = {place, shown: before?.shown ?? shown, by: before?.by ?? by, point, at: now, phone: before?.phone ?? random(), sent: false}
  write([...all.filter(a => a !== before), next])
  return next
}

const cards = new Map<string, {card: SnowCard; at: number}>()
const cardKey = ({at, run}: SnowPlace) => `${run} ${at[0].toFixed(3)} ${at[1].toFixed(3)}`

function asCard(d: SnowCard | undefined): SnowCard | null {
  if (!isPoint(d?.point)) return null
  return {point: d.point, people: isPoint(d.people?.point) ? d.people : null, last: isPoint(d.last?.point) ? d.last : null}
}

/** The server's answer as a card, kept for the next time the card opens. */
function take(place: SnowPlace, r: DayResult<SnowCard>, now: number): SnowCard | null {
  const card = r.ok ? asCard(r.data) : null
  if (card) cards.set(cardKey(place), {card, at: now})
  return card
}

/** What the snow is like there; null when nobody can say: no signal, no weather, an older server. */
export async function snowAt(place: SnowPlace, now = Date.now()): Promise<SnowCard | null> {
  const kept = cards.get(cardKey(place))
  if (kept && now - kept.at < FRESH_MS) return kept.card
  const q = new URLSearchParams({lat: place.at[0].toFixed(4), lon: place.at[1].toFixed(4), run: place.run})
  if (place.aspect !== null) q.set('aspect', String(Math.round(place.aspect)))
  if (place.slope !== null) q.set('slope', String(Math.round(place.slope)))
  const r = await dayRequest<SnowCard>(`/day/snow?${q}`, {}, undefined, TIMEOUT_MS)
  return take(place, r, now) ?? (!r.ok && r.status === 'offline' && kept && now - kept.at < COUNTS_MS ? kept.card : null)
}

/** The prediction for every hour that the sun view shows. `start`: the first hour, in seconds. */
export interface SnowHours { start: number; points: (SnowPoint | null)[] }
/** The weather behind it is three hours old at most (LATE_S in day/snowweather.py). */
const HOURS_FRESH_MS = 30 * 60_000
const hourly = new Map<string, {hours: SnowHours; at: number}>()

/** The snow of a slope in the hours to come; null when nobody can say. An older server answers for now only: null too. */
export async function snowHours({at: [lat, lon], aspect, slope}: Omit<SnowPlace, 'run'>, now = Date.now()): Promise<SnowHours | null> {
  const q = new URLSearchParams({lat: lat.toFixed(4), lon: lon.toFixed(4), run: 'sun', hours: '1'})
  if (aspect !== null) q.set('aspect', String(Math.round(aspect)))
  if (slope !== null) q.set('slope', String(Math.round(slope)))
  const key = String(q), kept = hourly.get(key)
  if (kept && now - kept.at < HOURS_FRESH_MS) return kept.hours
  const r = await dayRequest<SnowHours>(`/day/snow?${key}`, {}, undefined, TIMEOUT_MS)
  if (!r.ok) return r.status === 'offline' && kept && now - kept.at < COUNTS_MS ? kept.hours : null
  const {start, points} = r.data
  if (!Number.isFinite(start) || !Array.isArray(points)) return null
  const hours = {start, points: points.map(p => isPoint(p) ? p : null)}
  hourly.set(key, {hours, at: now})
  return hours
}
const ahead = new Map<string, number>()
/** Tells the server which area the map is on, to about 10 km, so that it has the weather there before a slope is tapped. */
export async function snowAhead([lat, lon]: [number, number], now = Date.now()): Promise<void> {
  const q = `lat=${lat.toFixed(1)}&lon=${lon.toFixed(1)}`
  if (now - (ahead.get(q) ?? -Infinity) < HOURS_FRESH_MS) return
  ahead.set(q, now)
  const r = await dayRequest<void>(`/day/snow/ahead?${q}`)
  if (!r.ok && r.status === 'offline') ahead.delete(q)
}

/** The prediction for a moment (ms); null outside the hours. */
export const pointAt = (h: SnowHours | null, at: number): SnowPoint | null => h?.points[Math.floor((at / 1000 - h.start) / 3600)] ?? null

let sending: Promise<Map<string, SnowCard>> | null = null
/** Sends what waits on the phone, one after the other; the cards that came back, by run. */
export function flushSnow(): Promise<Map<string, SnowCard>> {
  sending = (sending ?? Promise.resolve(new Map<string, SnowCard>())).then(sendAll, sendAll)
  return sending
}
async function sendAll(): Promise<Map<string, SnowCard>> {
  const back = new Map<string, SnowCard>()
  for (const a of read(Date.now()).filter(x => !x.sent)) {
    const now = Date.now(), {place, shown, by, point} = a
    const r = await dayRequest<SnowCard>('/day/snow', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      lat: Number(place.at[0].toFixed(4)), lon: Number(place.at[1].toFixed(4)), run: place.run, aspect: place.aspect === null ? null : Math.round(place.aspect),
      slope: place.slope === null ? null : Math.round(place.slope), shown, by, point, ago: Math.max(0, Math.round((now - a.at) / 1000)), phone: a.phone,
    })}, undefined, TIMEOUT_MS)
    // No signal, or a server that cannot now: it waits. A server that will never take it: it is done.
    if (!r.ok && (r.status === 'offline' || r.status >= 500 || r.status === 429)) break
    // The person may have changed the answer on the way: that one is still to be sent.
    write(read(now).map(x => x.phone === a.phone && x.at === a.at ? {...x, sent: true} : x))
    const card = take(place, r, now)
    if (card) back.set(place.run, card)
  }
  return back
}

/** Metres between two places on a slope. */
export function metres([lat, lon]: [number, number], [lat2, lon2]: [number, number]): number {
  return Math.hypot(lat2 - lat, (lon2 - lon) * Math.cos(lat * Math.PI / 180)) * 111_195
}

/** The slope of a recorded section. Where it is skied both ways, uphill or flat, its direction says nothing about the sun. */
export function sectionPlace(id: string, s: {heading: number; avg: number | null; kind?: string; up?: number; c: [number, number]}, lines: string[] | undefined, at: [number, number] | null): SnowPlace {
  const falls = s.kind === undefined && s.up === undefined && Number.isFinite(s.heading)
  return {at: at ?? [s.c[1], s.c[0]], run: lines?.[0] ?? id, aspect: falls ? ((s.heading % 360) + 360) % 360 : null, slope: s.avg === null ? null : Math.abs(s.avg)}
}

/** The slope of an official run without a section: which way it falls is not known. */
export const runPlace = (e: {id: string; avg: number}, at: [number, number]): SnowPlace => ({at, run: e.id, aspect: null, slope: Math.abs(e.avg)})

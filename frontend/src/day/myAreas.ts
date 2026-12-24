// The ski areas a person has skied in, from their own list of days. Worked out on the phone; nothing is sent anywhere.
import type {LatLon} from '../route/graph'
import type {ResortList} from './clean'
import type {MyUpload} from './client'

export interface MyArea {
  name: string; days: number; km: number
  /** The middle of the days skied there, or the area itself; null when neither is known. */
  at: LatLon | null
  /** The first day there, YYYY-MM-DD: only for the order in which the dots appear. */
  first: string
}
export interface MyAreas {
  /** The most days first. */
  areas: MyArea[]
  /** All days, also those of no known area. */
  days: number; km: number
  /** Days of no known area. */
  unnamed: number
}

const middle = (a: number[]) => (Math.min(...a) + Math.max(...a)) / 2
const mean = (a: number[]) => a.reduce((n, v) => n + v, 0) / a.length

/** Every day counts, also a hidden one and one that waits for tonight. `centres`: the areas' own points. */
export function myAreas(uploads: MyUpload[], centres: ResortList): MyAreas {
  const by = new Map<string, MyUpload[]>()
  for (const u of uploads) if (u.resort) by.set(u.resort, [...by.get(u.resort) ?? [], u])
  const areas = [...by].map(([name, days]): MyArea => {
    const spots = days.map(d => d.sketch.filter(p => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])))
      .filter(s => s.length > 0).map((s): LatLon => [middle(s.map(p => p[1])), middle(s.map(p => p[0]))])
    const own = centres.find(c => c[0] === name)
    return {name, days: days.length, km: days.reduce((n, d) => n + d.km, 0), first: days.map(d => d.date ?? d.added).sort()[0],
      at: spots.length ? [mean(spots.map(s => s[0])), mean(spots.map(s => s[1]))] : own ? [own[1], own[2]] : null}
  })
  areas.sort((a, b) => b.days - a.days || b.km - a.km || a.name.localeCompare(b.name))
  return {areas, days: uploads.length, km: uploads.reduce((n, u) => n + u.km, 0), unnamed: uploads.filter(u => !u.resort).length}
}

/** The order in which the dots appear: the oldest first. */
export const byFirst = (areas: MyArea[]): MyArea[] => [...areas].sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0))

/** An area's name for a label: the first of several, without "Skigebiet", and a long one only up to its first place. */
export function shortName(name: string): string {
  const first = name.split(',')[0].trim().replace(/^(skigebiet|ski ?area)\s+/i, '')
  return (first.length > 20 ? first.split(/ [-–] |\//)[0].trim() : first) || name
}

/** west, south, east, north of all dots. */
export function boundsOf(areas: Pick<MyArea, 'at'>[]): [number, number, number, number] | null {
  const at = areas.flatMap(a => (a.at ? [a.at] : []))
  if (at.length === 0) return null
  const lat = at.map(p => p[0]), lon = at.map(p => p[1])
  return [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)]
}

/** From this zoom one ski area fills the screen: the map is the normal one there, without the dots. */
const NEAR_ZOOM = 11.5
export const isNear = (zoom: number): boolean => zoom >= NEAR_ZOOM

/** The size of a dot: it grows with the days, slowly. */
export const dotRadius = (days: number): number => Math.min(22, 13 + 2 * Math.sqrt(days - 1))

/** The room between a dot and its name. */
export const LABEL_GAP = 3

/** A dot on the screen: its middle and radius, and the size of its name. */
export interface Dot { x: number; y: number; r: number; w: number; h: number }
export type Side = 'under' | 'over' | 'right' | 'left'
const SIDES: Side[] = ['under', 'over', 'right', 'left']
type Box = [number, number, number, number]
const hit = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

/** The top left corner of a name on this side of its dot. */
export function labelCorner(d: Dot, side: Side): [number, number] {
  const off = d.r + LABEL_GAP
  if (side === 'under') return [d.x - d.w / 2, d.y + off]
  if (side === 'over') return [d.x - d.w / 2, d.y - off - d.h]
  return [side === 'right' ? d.x + off : d.x - off - d.w, d.y - d.h / 2]
}

/** Where each name can stand without covering a dot, another name or running over an edge; null: nowhere. The first dots go first. */
export function placeLabels(dots: Dot[], width: number, height = Infinity): (Side | null)[] {
  const taken = dots.map((d): Box => [d.x - d.r, d.y - d.r, d.x + d.r, d.y + d.r])
  return dots.map(d => {
    for (const side of SIDES) {
      const [x, y] = labelCorner(d, side), box: Box = [x, y, x + d.w, y + d.h]
      if (x < 0 || y < 0 || box[2] > width || box[3] > height || taken.some(b => hit(box, b))) continue
      taken.push(box)
      return side
    }
    return null
  })
}

/** The biggest piece of the map (`view`, px) with the picture's shape, the dots in its middle. */
export function cropFor(dots: [number, number][], view: {w: number; h: number}, aspect: number): {x: number; y: number; w: number; h: number} {
  const w = Math.min(view.w, view.h * aspect), h = w / aspect
  const place = (at: number[], size: number, room: number) => Math.round(Math.max(0, Math.min(room - size, middle(at) - size / 2)))
  return {x: place(dots.map(d => d[0]), w, view.w), y: place(dots.map(d => d[1]), h, view.h), w, h}
}

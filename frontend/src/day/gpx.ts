// Safe GPX reading in the browser: the port of day/gpx.py. Only trkpt lat/lon and their ele and
// time children are read. The size limit (5 MB) is checked by the caller on File.size.
import type {Seg} from './clean'

export const MAX_BYTES = 5 * 1024 * 1024
export const MAX_POINTS = 200_000
export const MAX_SEGMENTS = 50
const ELE_MIN = -500.0
const ELE_MAX = 9000.0
const MIN_YEAR = 1990
const MAX_YEAR = 2100
const MAX_OFFSET_H = 14
const MIN_T = Date.UTC(MIN_YEAR, 0, 1) / 1000
const MAX_T = Date.UTC(MAX_YEAR + 1, 0, 1) / 1000

/** code: too_large | not_gpx | doctype | too_many_points | too_many_segments | bad_point | no_time */
export class GpxError extends Error {
  code: string
  constructor(code: string) {
    super(code)
    this.name = 'GpxError'
    this.code = code
  }
}

/** The little of an XML element the reader needs, so the extraction runs without a DOM. */
export interface XmlNode {
  /** tag name, with or without a namespace prefix */
  name: string
  attr(name: string): string | null
  children: XmlNode[]
  text: string
}

/** Parses XML text; null when it is not well-formed. */
export type XmlParser = (text: string) => XmlNode | null

function wrap(el: Element): XmlNode {
  return {
    name: el.localName,
    attr: n => el.getAttribute(n),
    get children() { return Array.from(el.children, wrap) },
    get text() { return el.textContent ?? '' },
  }
}

export const domParser: XmlParser = text => {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) return null
  return doc.documentElement ? wrap(doc.documentElement) : null
}

const local = (name: string) => name.slice(name.lastIndexOf(':') + 1)

const TIME = /^([0-9]{4})-([0-9]{2})-([0-9]{2})[Tt ]([0-9]{2}):([0-9]{2}):([0-9]{2})(\.[0-9]+)?([Zz]|[+-][0-9]{2}:?[0-9]{2})?$/

/** ISO 8601 with Z, an offset or none (taken as UTC), optional fraction. null when invalid. */
export function parseTime(text: string | null | undefined): number | null {
  const m = TIME.exec((text ?? '').trim())
  if (!m) return null
  const [y, mo, d, h, mi, s] = [1, 2, 3, 4, 5, 6].map(i => parseInt(m[i], 10))
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (y < MIN_YEAR - 1 || y > MAX_YEAR + 1 || mo < 1 || mo > 12 || d < 1 || d > days[mo - 1] || h > 23 || mi > 59 || s > 59) return null
  const date = new Date(0)
  date.setUTCFullYear(y, mo - 1, d)
  date.setUTCHours(h, mi, s, 0)
  let t = date.getTime() / 1000
  if (m[7]) t += parseFloat(m[7])
  const zone = m[8]
  if (zone && zone !== 'Z' && zone !== 'z') {
    const sign = zone[0] === '+' ? 1 : -1
    const digits = zone.slice(1).replace(':', '')
    const oh = parseInt(digits.slice(0, 2), 10)
    const om = parseInt(digits.slice(2), 10)
    if (oh > MAX_OFFSET_H || om > 59) return null
    t -= sign * (oh * 3600 + om * 60)
  }
  if (!(t >= MIN_T && t < MAX_T)) return null // the UTC year, after the offset
  return t
}

const NUMBER = /^[+-]?(?:[0-9]+(?:_[0-9]+)*\.?(?:[0-9]+(?:_[0-9]+)*)?|\.[0-9]+(?:_[0-9]+)*)(?:[eE][+-]?[0-9]+(?:_[0-9]+)*)?$/

/** A finite decimal number, or null (nothing like hex, empty text or NaN gets through). */
export function parseNumber(text: string | null | undefined): number | null {
  if (text == null) return null
  const t = text.trim()
  if (!NUMBER.test(t)) return null
  const v = Number(t.replace(/_/g, ''))
  return Number.isFinite(v) ? v : null
}

/** The points of every trkseg of an already parsed document. */
export function extractSegments(root: XmlNode): Seg[] {
  if (local(root.name) !== 'gpx') throw new GpxError('not_gpx')
  const segElems: XmlNode[] = []
  const stack = [root]
  while (stack.length) { // document order
    const e = stack.pop()!
    if (local(e.name) === 'trkseg') segElems.push(e)
    const kids = e.children
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i])
  }
  if (segElems.length > MAX_SEGMENTS) throw new GpxError('too_many_segments')
  const ptLists = segElems.map(s => s.children.filter(c => local(c.name) === 'trkpt'))
  if (ptLists.reduce((n, l) => n + l.length, 0) > MAX_POINTS) throw new GpxError('too_many_points')

  const segments: Seg[] = []
  let untimed = false, noHeight = 0
  for (const elems of ptLists) {
    const points: Seg = []
    let usable = true
    for (const e of elems) {
      const lat = parseNumber(e.attr('lat'))
      const lon = parseNumber(e.attr('lon'))
      let ele: number | null = null
      let t: number | null = null
      for (const c of e.children) {
        const name = local(c.name)
        if (name === 'ele' && ele === null) ele = parseNumber(c.text)
        else if (name === 'time' && t === null) t = parseTime(c.text)
      }
      if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180
        || (ele !== null && (ele < ELE_MIN || ele > ELE_MAX))) throw new GpxError('bad_point')
      if (ele === null) { noHeight++; continue } // a watch leaves one out now and then: the point is dropped
      if (t === null) usable = false
      else points.push([lat, lon, ele, t])
    }
    if (!elems.length) continue
    if (!usable) { untimed = true; continue }
    if (!points.length) continue
    points.sort((a, b) => a[3] - b[3]) // stable: of equal times the first in file order stays
    const kept: Seg = []
    for (const p of points) if (!kept.length || p[3] !== kept[kept.length - 1][3]) kept.push(p)
    segments.push(kept)
  }
  // more than one in twenty: the file has no usable heights
  if (noHeight * 20 > ptLists.reduce((n, l) => n + l.length, 0)) throw new GpxError('bad_point')
  if (!segments.length) throw new GpxError(untimed ? 'no_time' : 'not_gpx')
  return segments
}

export function parseGpx(text: string, parse: XmlParser = domParser): Seg[] {
  if (/<!doctype/i.test(text)) throw new GpxError('doctype')
  let root: XmlNode | null = null
  try {
    root = parse(text)
  } catch {
    root = null
  }
  if (!root) throw new GpxError('not_gpx')
  return extractSegments(root)
}

// What a phone may hand over instead of a GPX file: a FIT file (what sports watches record) or a ZIP with recordings in
// it (what Garmin's website gives). Both become GPX on this device, so everything after it, the day server included,
// only ever meets GPX. The kind is told by the content: a file shared from another app may come without its real name.
import {GpxError, MAX_BYTES, MAX_POINTS} from './gpx'

/** A ZIP is held in memory while it is read. */
export const MAX_ZIP_BYTES = 50 * 1024 * 1024
const MAX_ZIP_FILES = 100

const DEG = 180 / 2 ** 31
/** FIT counts seconds from 31 December 1989 UTC. */
const FIT_EPOCH = Date.UTC(1989, 11, 31) / 1000
/** A smaller time is counted from when the watch was switched on. */
const MIN_FIT_TIME = 0x10000000
const RECORD = 20
const F_LAT = 0, F_LON = 1, F_ALT = 2, F_ALT_FINE = 78, F_TIME = 253

export interface FitPoint {
  lat: number
  lon: number
  ele: number | null
  /** Unix time, seconds */
  t: number
}

interface Definition { little: boolean; global: number; fields: {num: number; size: number}[]; bytes: number }

const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4
const isFit = (b: Uint8Array) => b.length > 12 && String.fromCharCode(b[8], b[9], b[10], b[11]) === '.FIT'

/** The points of a FIT recording. A file that breaks off (an empty battery) gives what came before the break. */
export function readFit(bytes: Uint8Array): FitPoint[] {
  if (!isFit(bytes)) throw new GpxError('not_gpx')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const points: FitPoint[] = []
  let start = 0
  // Several recordings may follow each other in one file, each with a header of its own.
  while (isFit(bytes.subarray(start))) {
    const header = bytes[start]
    if (header < 12) break
    const end = start + header + view.getUint32(start + 4, true)
    if (!readMessages(view, start + header, Math.min(end, bytes.length), points)) break
    start = end + 2 // the checksum
    if (start >= bytes.length) break
  }
  return points
}

/** False when the messages break off or make no sense: nothing after them can be found. */
function readMessages(view: DataView, from: number, end: number, points: FitPoint[]): boolean {
  const defs: (Definition | undefined)[] = []
  let at = from
  let clock = 0
  while (at < end) {
    const head = view.getUint8(at++)
    const compressed = (head & 0x80) !== 0
    if (!compressed && head & 0x40) {
      if (at + 5 > end) return false
      const little = view.getUint8(at + 1) === 0
      const global = view.getUint16(at + 2, little)
      const count = view.getUint8(at + 4)
      at += 5
      const def: Definition = {little, global, fields: [], bytes: 0}
      if (at + count * 3 > end) return false
      for (let i = 0; i < count; i++, at += 3) {
        const size = view.getUint8(at + 1)
        def.fields.push({num: view.getUint8(at), size})
        def.bytes += size
      }
      if (head & 0x20) { // fields that an app on the watch added: only their size matters
        if (at >= end) return false
        const own = view.getUint8(at++)
        if (at + own * 3 > end) return false
        for (let i = 0; i < own; i++, at += 3) def.bytes += view.getUint8(at + 1)
      }
      defs[head & 0x0f] = def
      continue
    }
    const def = defs[compressed ? (head >> 5) & 3 : head & 0x0f]
    if (!def || at + def.bytes > end) return false
    if (compressed) clock += ((head & 0x1f) - (clock & 0x1f) + 32) % 32
    const point = readRecord(view, at, def, clock, t => { clock = t })
    at += def.bytes
    if (point) {
      if (points.length >= MAX_POINTS) throw new GpxError('too_many_points')
      points.push(point)
    }
  }
  return true
}

/** One message: moves the clock on, and gives a point when it is a place with a time. */
function readRecord(view: DataView, at: number, def: Definition, clock: number, setClock: (t: number) => void): FitPoint | null {
  let lat: number | null = null, lon: number | null = null, coarse: number | null = null, fine: number | null = null
  let time = clock
  for (const {num, size} of def.fields) {
    if (num === F_TIME && size === 4) {
      const v = view.getUint32(at, def.little)
      if (v !== 0xffffffff) { time = v; setClock(v) }
    } else if (def.global === RECORD) {
      if ((num === F_LAT || num === F_LON) && size === 4) {
        const v = view.getInt32(at, def.little)
        if (v !== 0x7fffffff) { if (num === F_LAT) lat = v * DEG; else lon = v * DEG }
      } else if (num === F_ALT && size === 2) {
        const v = view.getUint16(at, def.little)
        if (v !== 0xffff) coarse = v / 5 - 500
      } else if (num === F_ALT_FINE && size === 4) {
        const v = view.getUint32(at, def.little)
        if (v !== 0xffffffff) fine = v / 5 - 500
      }
    }
    at += size
  }
  if (lat === null || lon === null || Math.abs(lat) > 90 || time < MIN_FIT_TIME) return null
  return {lat, lon, ele: fine ?? coarse, t: time + FIT_EPOCH}
}

/** Only the places, heights and times: nothing about the watch or its owner goes on. */
export function toGpx(points: FitPoint[]): string {
  const rows = points.map(p =>
    `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${p.ele === null ? '' : `<ele>${p.ele.toFixed(1)}</ele>`}<time>${new Date(p.t * 1000).toISOString().slice(0, 19)}Z</time></trkpt>`)
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="siterkep.hu" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>\n${rows.join('\n')}\n</trkseg></trk></gpx>\n`
}

const head = async (file: File) => new Uint8Array(await file.slice(0, 16).arrayBuffer())
const gpxName = (name: string) => `${name.replace(/\.(fit|gpx)$/i, '')}.gpx`

/** The same recording as GPX; a file that is not FIT comes back as it is. Throws GpxError when a FIT file cannot be used. */
export async function asGpx(file: File): Promise<File> {
  if (!isFit(await head(file))) return file
  if (file.size > MAX_BYTES) throw new GpxError('too_large')
  const points = readFit(new Uint8Array(await file.arrayBuffer()))
  if (!points.length) throw new GpxError('not_gpx')
  return new File([toGpx(points)], gpxName(file.name), {type: 'application/gpx+xml', lastModified: file.lastModified})
}

/** The picked files, with every ZIP replaced by the recordings in it. A ZIP that holds none, or cannot be read, stays
 *  in the list, so that the reader turns it away with a reason. */
export async function unpack(files: File[]): Promise<File[]> {
  const out: File[] = []
  for (const file of files) {
    const inside = file.size <= MAX_ZIP_BYTES ? await unzip(file) : []
    out.push(...(inside.length ? inside : [file]))
  }
  return out
}

async function unzip(file: File): Promise<File[]> {
  let count = 0
  let total = 0
  try {
    if (!isZip(await head(file))) return []
    const {unzipSync} = await import('fflate')
    // The sizes are the ZIP's own word, and also all the room its files get: a file that unpacks to more is cut off.
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {filter: e => {
      if (!/\.(fit|gpx)$/i.test(e.name) || /(^|\/)(__MACOSX\/|\.)/.test(e.name) || e.originalSize > MAX_BYTES) return false
      count++
      total += e.originalSize
      return count <= MAX_ZIP_FILES && total <= MAX_ZIP_BYTES
    }})
    return Object.entries(entries).map(([name, data]) =>
      new File([data as Uint8Array<ArrayBuffer>], name.slice(name.lastIndexOf('/') + 1), {lastModified: file.lastModified}))
  } catch {
    return []
  }
}

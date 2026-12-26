// Is a place at a ski lift or on a slope? The port of day/slopes.py, which has the file's format and the rule: both must
// give the same answer, so the preview cuts exactly what the server cuts.
import type {OnSlope, Pt, Seg} from './clean'

export const AT_LIFT_M = 50.0
export const ON_SLOPE_M = 25.0
const DEG = Math.PI / 180
const M_PER_DEG = 6371000.0 * DEG
const UNIT = 1e-5
/** The file's first line, which lists its cells, is shorter than this (a test of day/slopes.py holds it). */
const HEAD_BYTES = 65536

export const cellOf = (p: Pt) => `${Math.floor(p[0])}_${Math.floor(p[1])}`

export function inCell(data: Uint8Array, lat: number, lon: number): boolean {
  const kx = M_PER_DEG * Math.cos(lat * DEG)
  let at = 0
  let y = 0
  let x = 0
  const next = (): number => {
    let value = 0
    for (let shift = 0; ; shift += 7) {
      if (at >= data.length) throw new Error('slopes cut off')
      const byte = data[at++]
      value |= (byte & 127) << shift
      if (!(byte & 128)) return value >>> 0
    }
  }
  const step = (d: number) => d % 2 === 0 ? d / 2 : -(d + 1) / 2
  /** The next point, in metres from the place. */
  const point = (): [number, number] => {
    y += step(next())
    x += step(next())
    return [(x * UNIT - lon) * kx, (y * UNIT - lat) * M_PER_DEG]
  }
  for (let n = next(); n > 0; n--) {
    const [px, py] = point()
    if (px * px + py * py <= AT_LIFT_M * AT_LIFT_M) return true
  }
  for (let runs = next(); runs > 0; runs--) {
    let a: [number, number] | null = null
    for (let n = next(); n > 0; n--) {
      const b = point()
      const [ax, ay] = a ?? b
      const dx = b[0] - ax
      const dy = b[1] - ay
      const q = dx * dx + dy * dy
      const t = q > 0 ? Math.min(1.0, Math.max(0.0, -(ax * dx + ay * dy) / q)) : 0.0
      const nx = ax + t * dx
      const ny = ay + t * dy
      if (nx * nx + ny * ny <= ON_SLOPE_M * ON_SLOPE_M) return true
      a = b
    }
  }
  return false
}

/** Bytes [from, from + length) of the file: only those travel when the host answers ranges, else the whole file does. */
async function bytes(fetchFn: typeof fetch, url: string, from: number, length: number): Promise<Uint8Array> {
  const res = await fetchFn(url, {headers: {Range: `bytes=${from}-${from + length - 1}`}})
  if (!res.ok) throw new Error(`slopes ${res.status}`)
  const got = new Uint8Array(await res.arrayBuffer())
  return res.status === 206 ? got : got.subarray(from, from + length)
}

type Head = {cells: Record<string, [number, number]>; body: number}
let head: Promise<Head> | null = null
const cells = new Map<string, Promise<Uint8Array>>()

function loadHead(fetchFn: typeof fetch, url: string): Promise<Head> {
  if (!head) {
    const p = (async () => {
      const first = await bytes(fetchFn, url, 0, HEAD_BYTES)
      const end = first.indexOf(10)
      if (end < 0) throw new Error('slopes shape')
      return {cells: (JSON.parse(new TextDecoder().decode(first.subarray(0, end))) as Head).cells, body: end + 1}
    })()
    head = p
    p.catch(() => { if (head === p) head = null })
  }
  return head
}

/** The question for one day: loads the cells of day-slopes.bin (a copy of day/slopes.bin; a test keeps them equal) that
 *  the day passes through. Null when they cannot be loaded: the preview then cuts both ends, as it does without a net. */
export async function loadSlopes(segments: Seg[], fetchFn: typeof fetch = fetch, url = `${import.meta.env.BASE_URL}day-slopes.bin`): Promise<OnSlope | null> {
  try {
    const h = await loadHead(fetchFn, url)
    const mine = new Map<string, Uint8Array>()
    const names = new Set(segments.flatMap(s => s.map(cellOf)))
    await Promise.all([...names].filter(name => h.cells[name]).map(async name => {
      const [at, length] = h.cells[name]
      let p = cells.get(name)
      if (!p) {
        p = bytes(fetchFn, url, h.body + at, length)
        cells.set(name, p)
        p.catch(() => cells.delete(name))
      }
      mine.set(name, await p)
    }))
    return p => {
      const data = mine.get(cellOf(p))
      return data !== undefined && inCell(data, p[0], p[1])
    }
  } catch {
    return null
  }
}

/** For tests. */
export const _forgetSlopes = () => { head = null; cells.clear() }

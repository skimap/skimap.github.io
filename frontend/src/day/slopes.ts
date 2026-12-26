// Is a place at a ski lift or on a slope? The port of day/slopes.py, which has the file's format and the rule: both must
// give the same answer, so the preview cuts exactly what the server cuts.
import type {OnSlope, Pt, Seg} from './clean'

export const AT_LIFT_M = 50.0
export const ON_SLOPE_M = 25.0
const DEG = Math.PI / 180
const M_PER_DEG = 6371000.0 * DEG
const UNIT = 1e-5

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

/** The cells already loaded; null: there is no lift or slope in it. */
const cells = new Map<string, Promise<Uint8Array | null>>()

function loadCell(name: string, fetchFn: typeof fetch, base: string): Promise<Uint8Array | null> {
  let p = cells.get(name)
  if (!p) {
    p = (async () => {
      const res = await fetchFn(`${base}${name}.bin`)
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`slopes ${res.status}`)
      return new Uint8Array(await res.arrayBuffer())
    })()
    cells.set(name, p)
    p.catch(() => cells.delete(name))
  }
  return p
}

/** The question for one day: loads the cells of day/slopes.bin that the day passes through (daySlopes.ts makes a file of
 *  each). Null when they cannot be loaded: the preview then cuts both ends. */
export async function loadSlopes(segments: Seg[], fetchFn: typeof fetch = fetch, base = `${import.meta.env.BASE_URL}day-slopes/`): Promise<OnSlope | null> {
  try {
    const names = [...new Set(segments.flatMap(s => s.map(cellOf)))]
    const mine = new Map(await Promise.all(names.map(async name => [name, await loadCell(name, fetchFn, base)] as const)))
    return p => {
      const data = mine.get(cellOf(p))
      return !!data && inCell(data, p[0], p[1])
    }
  } catch {
    return null
  }
}

/** For tests. */
export const _forgetSlopes = () => cells.clear()

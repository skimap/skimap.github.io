// Day cleaning in the browser. A line-by-line port of day/clean.py (the docstring there is the
// authority, steps 1-9); the shared fixtures in tests/fixtures/day pin both.

/** lat, lon, ele, unix seconds */
export type Pt = [number, number, number, number]
export type Seg = Pt[]

export interface Part { points: Pt[]; drop: number; length: number }
export interface CleanResult { parts: Part[]; season: string; droppedJumps: number; leftOut: string[] }

export const MAX_SPEED_JUMP = 55.0
export const MAX_VRATE = 15.0
const JUMPS_BEFORE_SPLIT = 3
export const GAP_S = 300
export const MAX_STEP_M = 250.0 // a longer step is a hole in the recording (ski_renderer has the same)
export const GRAD_HALF_WINDOW_M = 15.0
export const SPEED_WINDOW_S = 20
export const DOWN_GRAD = 0.03
export const MIN_SPEED = 1.5
export const MAX_SPEED = 35.0
export const MERGE_GAP_M = 40.0
export const RISE_MAX_LEN_M = 600.0 // a rise or a flat no longer than this stays in the run
export const RISE_MAX_CLIMB_M = 25.0
export const RISE_MAX_S = 360
export const RISE_FREE_CLIMB_M = 5.0 // a higher climb needs as much descent on both sides
export const CARPET_MIN_NET_M = 12.0 // magic carpet: a slow, long climb
export const CARPET_MIN_S = 120
export const CARPET_MAX_SPEED = 2.5 // m/s
export const TOW_MIN_NET_M = 8.0 // short drag lift or chair: straight and steady
export const TOW_MIN_S = 40
export const TOW_MIN_SPEED = 1.5 // m/s
export const TOW_MAX_SPEED = 6.0 // m/s
export const TOW_MAX_DETOUR = 1.05 // track length over straight distance
export const TOW_MAX_SPEED_SPREAD = 0.35 // standard deviation over mean of the step speeds
export const RUNOUT_MAX_M = 600.0
export const RUNOUT_GRAD = 0.01
export const RUNOUT_STOP_M = 3.0
export const RUNOUT_KEEP_M = 1.0
export const MIN_PART_DROP_M = 30.0
export const MIN_PART_LEN_M = 150.0
export const ROAD_P95_SPEED = 25.0
export const ROAD_MAX_GRAD = 0.06
export const TRIM_M = 300.0
export const MAX_PARTS = 80
export const MAX_DAY_H = 20
const EARTH_RADIUS = 6371000.0
const DEG = Math.PI / 180.0

/** code: no_skiing | too_many_parts | too_long */
export class CleanError extends Error {
  code: string
  constructor(code: string) {
    super(code)
    this.name = 'CleanError'
    this.code = code
  }
}

/** UTC time in [1 July Y, 1 July Y+1) gives 'Y-(Y+1)%100', e.g. '2025-26'. */
export function seasonOf(unixTime: number): string {
  const d = new Date(unixTime * 1000)
  const y = d.getUTCMonth() + 1 >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`
}

export function dist(a: Pt, b: Pt): number {
  const p1 = a[0] * DEG
  const p2 = b[0] * DEG
  const s1 = Math.sin((p2 - p1) / 2)
  const s2 = Math.sin(((b[1] - a[1]) * DEG) / 2)
  const h = s1 * s1 + Math.cos(p1) * Math.cos(p2) * s2 * s2
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1.0, Math.sqrt(h)))
}

function removeJumps(seg: Seg): [Seg[], number] {
  const out: Seg[] = []
  let cur: Seg = [seg[0]]
  let run = 0
  let dropped = 0
  let pending: Pt[] = []
  const stack: Pt[] = []
  let pos = 1
  while (stack.length || pos < seg.length) {
    const p = stack.length ? stack.pop()! : seg[pos++]
    const q = cur[cur.length - 1]
    const dt = p[3] - q[3]
    const bad = dt <= 0 || dist(q, p) > MAX_SPEED_JUMP * dt || Math.abs(p[2] - q[2]) > MAX_VRATE * dt
    if (!bad) {
      cur.push(p)
      run = 0
      pending = []
    } else if (run < JUMPS_BEFORE_SPLIT) {
      run += 1
      dropped += 1
      pending.push(p)
    } else if (cur.length === 1) { // a lone glitch: forget it and re-check what followed
      dropped += 1 - pending.length
      cur = [pending[0]]
      stack.push(p, pending[2], pending[1])
      run = 0
      pending = []
    } else {
      out.push(cur)
      cur = [p]
      run = 0
      pending = []
    }
  }
  out.push(cur)
  return [out, dropped]
}

function splitGaps(seg: Seg): Seg[] {
  const out: Seg[] = []
  let cur: Seg = [seg[0]]
  for (const p of seg.slice(1)) {
    if (p[3] - cur[cur.length - 1][3] > GAP_S || dist(cur[cur.length - 1], p) > MAX_STEP_M) {
      out.push(cur)
      cur = []
    }
    cur.push(p)
  }
  out.push(cur)
  return out
}

function analyse(pts: Seg): {cum: number[]; grad: number[]; speed: number[]} {
  const n = pts.length
  const cum: number[] = new Array(n).fill(0)
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + dist(pts[i - 1], pts[i])
  const grad: number[] = new Array(n).fill(0)
  const speed: number[] = new Array(n).fill(0)
  let j = 0, k = 0, a = 0, b = 0
  const half = SPEED_WINDOW_S / 2
  for (let i = 0; i < n; i++) {
    while (cum[i] - cum[j] > GRAD_HALF_WINDOW_M) j++
    if (k < i) k = i
    while (k + 1 < n && cum[k] - cum[i] < GRAD_HALF_WINDOW_M) k++
    const span = cum[k] - cum[j]
    grad[i] = span > 1.0 ? (pts[k][2] - pts[j][2]) / span : 0.0
    while (pts[a][3] < pts[i][3] - half) a++
    if (b < i) b = i
    while (b + 1 < n && pts[b + 1][3] <= pts[i][3] + half) b++
    // no other point so near in time: the neighbours
    const [lo, hi] = b > a ? [a, b] : [Math.max(i - 1, 0), Math.min(i + 1, n - 1)]
    speed[i] = hi > lo ? (cum[hi] - cum[lo]) / (pts[hi][3] - pts[lo][3]) : 0.0
  }
  return {cum, grad, speed}
}

function p95(values: number[]): number {
  const s = [...values].sort((x, y) => x - y)
  return s[Math.floor((95 * s.length + 99) / 100) - 1]
}

/** Was the climb between points b and c ridden up on a lift? */
export function liftLike(pts: Seg, cum: number[], from: number, to: number): boolean {
  let low = from
  let gain = 0.0
  let b = from
  let c = to
  for (let x = from; x <= to; x++) {
    if (pts[x][2] <= pts[low][2]) low = x
    else if (pts[x][2] - pts[low][2] > gain) {
      gain = pts[x][2] - pts[low][2]
      b = low
      c = x
    }
  }
  if (gain <= 0) return false
  const length = cum[c] - cum[b]
  const secs = pts[c][3] - pts[b][3]
  const net = pts[c][2] - pts[b][2]
  if (secs <= 0) return false
  const v = length / secs
  if (net >= CARPET_MIN_NET_M && secs >= CARPET_MIN_S && v < CARPET_MAX_SPEED) return true
  if (net >= TOW_MIN_NET_M && secs >= TOW_MIN_S && v >= TOW_MIN_SPEED && v <= TOW_MAX_SPEED
      && length <= TOW_MAX_DETOUR * dist(pts[b], pts[c])) {
    let steps: number[] = []
    for (let x = b; x < c; x++) {
      if (pts[x + 1][3] > pts[x][3]) steps.push((cum[x + 1] - cum[x]) / (pts[x + 1][3] - pts[x][3]))
    }
    if (steps.length > 2) steps = steps.slice(1, -1) // the first and last step may still be partly skied
    let mean = 0.0
    let variance = 0.0
    for (const q of steps) mean += q
    mean /= steps.length
    for (const q of steps) variance += (q - mean) * (q - mean)
    return Math.sqrt(variance / steps.length) <= TOW_MAX_SPEED_SPREAD * mean
  }
  return false
}

/** Does the downhill stretch `nxt` = [s, e] go on the joined run `run` = [s, e]? */
function joins(pts: Seg, cum: number[], run: [number, number], nxt: [number, number]): boolean {
  const b = run[1]
  const c = nxt[0]
  if (cum[c] - cum[b] > RISE_MAX_LEN_M || pts[c][3] - pts[b][3] > RISE_MAX_S) return false
  let low = pts[b][2]
  let climb = 0.0
  for (let x = b; x <= c; x++) {
    low = Math.min(low, pts[x][2])
    climb = Math.max(climb, pts[x][2] - low)
  }
  if (climb > RISE_MAX_CLIMB_M) return false
  if (climb > RISE_FREE_CLIMB_M && climb > Math.min(pts[run[0]][2] - pts[b][2], pts[c][2] - pts[nxt[1]][2])) return false
  return !liftLike(pts, cum, b, c)
}

/** The run's end after the flat it still glides over; points from `limit` on are not its own. */
function runout(pts: Seg, cum: number[], speed: number[], end: number, limit: number): number {
  let low = pts[end][2]
  let lowAt = end
  let x = end
  let good = end
  while (x + 1 < limit && cum[x + 1] - cum[end] <= RUNOUT_MAX_M && speed[x + 1] >= MIN_SPEED && speed[x + 1] <= MAX_SPEED) {
    x++
    if (pts[x][2] <= low) {
      low = pts[x][2]
      lowAt = x
    }
    const over = pts[x][2] - low - RUNOUT_GRAD * (cum[x] - cum[lowAt])
    if (over > RUNOUT_STOP_M) break
    if (over <= RUNOUT_KEEP_M) good = x
  }
  return good
}

function pieceParts(pts: Seg): {parts: Part[]; road: boolean; liftM: number; flatM: number} {
  const n = pts.length
  const {cum, grad, speed} = analyse(pts)
  const down = pts.map((_, i) => grad[i] <= -DOWN_GRAD && speed[i] >= MIN_SPEED && speed[i] <= MAX_SPEED)
  const stretches: [number, number][] = []
  let i = 0
  while (i < n) {
    if (!down[i]) { i++; continue }
    const s = i
    while (i + 1 < n && down[i + 1]) i++
    if (stretches.length && cum[s] - cum[stretches[stretches.length - 1][1]] < MERGE_GAP_M) stretches[stretches.length - 1][1] = i
    else stretches.push([s, i])
    i++
  }
  const runs: {range: [number, number]; downhill: [number, number][]}[] = []
  for (const st of stretches) {
    const last = runs[runs.length - 1]
    if (last && joins(pts, cum, last.range, st)) {
      last.range[1] = st[1]
      last.downhill.push(st)
    } else runs.push({range: [st[0], st[1]], downhill: [st]})
  }
  const parts: Part[] = []
  let road = false
  const inPart: boolean[] = new Array(n).fill(false)
  for (let k = 0; k < runs.length; k++) {
    const {range: [s, last], downhill} = runs[k]
    if (pts[s][2] - pts[last][2] < MIN_PART_DROP_M || cum[last] - cum[s] < MIN_PART_LEN_M) continue
    if (p95(speed.slice(s, last + 1)) > ROAD_P95_SPEED) {
      let downDrop = 0.0
      let downLength = 0.0
      for (const [a, b] of downhill) {
        downDrop += pts[a][2] - pts[b][2]
        downLength += cum[b] - cum[a]
      }
      // stretches of one point each have no length: then the whole run's gradient counts
      const grade = downLength > 0 ? downDrop / downLength : (pts[s][2] - pts[last][2]) / (cum[last] - cum[s])
      if (grade < ROAD_MAX_GRAD) {
        road = true
        continue
      }
    }
    const e = runout(pts, cum, speed, last, k + 1 < runs.length ? runs[k + 1].range[0] : n)
    const drop = pts[s][2] - pts[e][2]
    const length = cum[e] - cum[s]
    const t0 = pts[s][3]
    parts.push({
      points: pts.slice(s, e + 1).map(p => [p[0], p[1], p[2], Math.floor(p[3] - t0 + 0.5)] as Pt),
      drop,
      length,
    })
    for (let x = s; x <= e; x++) inPart[x] = true
  }
  let liftM = 0.0
  let flatM = 0.0
  for (let x = 1; x < n; x++) {
    if (!inPart[x]) {
      if (grad[x] >= DOWN_GRAD) liftM += cum[x] - cum[x - 1]
      else flatM += cum[x] - cum[x - 1]
    }
  }
  return {parts, road, liftM, flatM}
}

/** Exposed for the tests that pin the road rule on a single piece. */
export const _pieceParts = pieceParts

/** Resorts as [name, lat, lon], in the order day/resorts.py load_resorts() gives them. */
export type ResortList = [string, number, number][]

export type OnSlope = (p: Pt) => boolean

const RESORT_KM = 5.0
const RESORT_BOX_DEG = 0.1

/** day/resorts.py guess_resort for one point: is it within RESORT_KM of a resort (its own haversine, R = 6371.0088 km)? */
export function inResort(p: Pt, resorts: ResortList): boolean {
  for (const [, rlat, rlon] of resorts) {
    if (Math.abs(rlat - p[0]) > RESORT_BOX_DEG || Math.abs(rlon - p[1]) > RESORT_BOX_DEG) continue
    const p1 = p[0] * DEG
    const p2 = rlat * DEG
    const s1 = Math.sin((p2 - p1) / 2)
    const s2 = Math.sin((rlon - p[1]) * DEG / 2)
    const h = s1 * s1 + Math.cos(p1) * Math.cos(p2) * s2 * s2
    if (6371.0088 * 2 * Math.asin(Math.min(1.0, Math.sqrt(h))) <= RESORT_KM) return true
  }
  return false
}

/** `onSlope`: is a point at a lift or on a slope (slopes.ts)? A day's end there is not cut. */
export function cleanDay(segments: Seg[], resorts?: ResortList | null, onSlope?: OnSlope | null): CleanResult {
  let dropped = 0
  let pieces: Seg[] = []
  let dayFirst: Pt | null = null
  let dayLast: Pt | null = null
  for (const seg of segments) {
    for (const p of seg) {
      if (dayFirst === null || p[3] < dayFirst[3]) dayFirst = p
      if (dayLast === null || p[3] > dayLast[3]) dayLast = p
    }
  }
  for (const seg of segments) {
    if (!seg.length) continue
    const [subs, d] = removeJumps(seg)
    dropped += d
    for (const sub of subs) pieces.push(...splitGaps(sub))
  }
  if (!pieces.length) throw new CleanError('no_skiing')
  let firstT = Infinity
  let lastT = -Infinity
  for (const p of pieces) {
    firstT = Math.min(firstT, p[0][3])
    lastT = Math.max(lastT, p[p.length - 1][3])
  }
  const span = lastT - firstT
  pieces = pieces.filter(p => p.length >= 2)
  if (!pieces.length) throw new CleanError('no_skiing')
  let survFirst: Pt | null = null
  let survLast: Pt | null = null
  for (const piece of pieces) {
    for (const p of piece) {
      if (survFirst === null || p[3] < survFirst[3]) survFirst = p
      if (survLast === null || p[3] > survLast[3]) survLast = p
    }
  }
  // at a lift or on a slope there is no private place to hide
  const openFirst = !!onSlope && onSlope(dayFirst!) && onSlope(survFirst!)
  const openLast = !!onSlope && onSlope(dayLast!) && onSlope(survLast!)
  const ends: Pt[] = [...(openFirst ? [] : [dayFirst!, survFirst!]), ...(openLast ? [] : [dayLast!, survLast!])]
  // an end inside a resort is the lift station, not a private place: only the others are erased by radius
  const counted = resorts && resorts.length ? ends.filter(e => !inResort(e, resorts)) : ends
  pieces.sort((a, b) => a[0][3] - b[0][3]) // stable

  // privacy trim: along-track distance over the whole day, nothing added across pieces
  const dists: number[][] = []
  let total = 0.0
  for (const piece of pieces) {
    const row = [total]
    for (let i = 1; i < piece.length; i++) {
      total += dist(piece[i - 1], piece[i])
      row.push(total)
    }
    dists.push(row)
  }
  const seq: [number, number][] = []
  pieces.forEach((piece, pi) => piece.forEach((_, i) => seq.push([pi, i])))
  const inside: number[] = []
  const before: number[] = []
  seq.forEach(([pi, i], x) => {
    if (dists[pi][i] >= TRIM_M) inside.push(x)
    if (dists[pi][i] <= total - TRIM_M) before.push(x)
  })
  const away = (x: number, from: Pt[]) => from.every(e => dist(pieces[seq[x][0]][seq[x][1]], e) >= TRIM_M)
  let start = inside.find(x => away(x, [dayFirst!, survFirst!])) ?? inside[0] ?? -1
  before.reverse()
  let end = before.find(x => away(x, [dayLast!, survLast!])) ?? before[0] ?? -1
  if (openFirst) start = 0
  if (openLast) end = seq.length - 1
  const trimmed: Seg[] = []
  if (start >= 0 && end >= start) {
    let cur: Seg | null = null
    let curPi = -1
    for (const [pi, i] of seq.slice(start, end + 1)) {
      const p = pieces[pi][i]
      if (counted.some(e => dist(p, e) < TRIM_M)) {
        cur = null
        continue
      }
      if (cur === null || pi !== curPi) {
        cur = []
        curPi = pi
        trimmed.push(cur)
      }
      cur.push(p)
    }
  }

  const parts: Part[] = []
  let road = false
  let liftM = 0.0
  let flatM = 0.0
  for (const piece of trimmed) {
    const r = pieceParts(piece)
    parts.push(...r.parts)
    road = road || r.road
    liftM += r.liftM
    flatM += r.flatM
  }
  const leftOut: string[] = []
  if (liftM >= MIN_PART_LEN_M) leftOut.push('lifts')
  if (road) leftOut.push('road')
  if (flatM >= MIN_PART_LEN_M) leftOut.push('flat')
  if (dropped > 0) leftOut.push('jumps')

  if (!parts.length) throw new CleanError('no_skiing')
  if (parts.length > MAX_PARTS) throw new CleanError('too_many_parts')
  if (span > MAX_DAY_H * 3600) throw new CleanError('too_long')
  return {parts, season: seasonOf(firstT), droppedJumps: dropped, leftOut}
}

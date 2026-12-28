// The pure parts of the track panel: nearest point, trim and cut bodies, which buttons and fields to show.
import type {StringKey} from '../i18n'
import type {Edits, StudioReport, TrackRow} from './api'
import {applyEdits} from './edits'

/** The flattened index of the point nearest to [lon, lat] (planar distance, longitude scaled by cos(lat)). */
export function nearestIndex(pieces: (number | null)[][][], at: [number, number]): number {
  const k = Math.cos(at[1] * Math.PI / 180)
  let best = 0, bestD = Infinity, i = 0
  for (const piece of pieces) {
    for (const p of piece) {
      const dy = (p[0] as number) - at[1], dx = ((p[1] as number) - at[0]) * k
      const d = dx * dx + dy * dy
      if (d < bestD) { bestD = d; best = i }
      i++
    }
  }
  return best
}

/** The handles of the panel: the ends to keep and the stretch to cut out, as flat point indices. */
export interface Draft { start: number; end: number; cutFrom: number; cutTo: number }

export function draftFor(edits: Edits | null, n: number): Draft {
  const start = edits?.keep?.[0] ?? 0, end = edits?.keep?.[1] ?? Math.max(0, n - 1)
  const mid = Math.floor((start + end) / 2)
  return {start, end, cutFrom: mid, cutTo: mid}
}

/** A click on the map moves the handle whose point is nearest (by index) to the clicked point. */
export function moveHandle(d: Draft, index: number): Draft {
  const keys = ['start', 'end', 'cutFrom', 'cutTo'] as const
  let key: typeof keys[number] = keys[0]
  for (const k of keys) if (Math.abs(d[k] - index) < Math.abs(d[key] - index)) key = k
  const next = {...d, [key]: index}
  if (next.start > next.end) [next.start, next.end] = [next.end, next.start]
  if (next.cutFrom > next.cutTo) [next.cutFrom, next.cutTo] = [next.cutTo, next.cutFrom]
  return next
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Cuts sorted, each a <= b, overlapping or adjacent ones merged: the order the server's normalize_edits needs. */
function mergeCuts(cuts: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  for (const [a, b] of [...cuts].sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
    const last = out[out.length - 1]
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

/** The edits for keeping points start..end (either order). Cuts outside the new keep are dropped, the ones
 *  that straddle it clamped. Null when nothing is left to change. */
export function trimEdits(edits: Edits | null, start: number, end: number, n: number): Edits | null {
  const lo = clamp(Math.min(start, end), 0, n - 1), hi = clamp(Math.max(start, end), 0, n - 1)
  const keep: [number, number] | null = lo === 0 && hi === n - 1 ? null : [lo, hi]
  const cuts = mergeCuts((edits?.cuts ?? []).filter(([a, b]) => b >= lo && a <= hi)
    .map(([a, b]): [number, number] => [Math.max(a, lo), Math.min(b, hi)]))
  return keep === null && cuts.length === 0 ? null : {keep, cuts}
}

/** The edits with points a..b (either order) cut out too, clamped to the kept part (and to `n` points when given). */
export function cutEdits(edits: Edits | null, a: number, b: number, n?: number): Edits {
  const keep = edits?.keep ?? null
  const lo = keep ? keep[0] : 0, hi = keep ? keep[1] : n !== undefined ? n - 1 : Infinity
  const from = Math.max(Math.min(a, b), lo), to = Math.min(Math.max(a, b), hi)
  const cuts = edits?.cuts ?? []
  return {keep, cuts: from > to ? cuts : mergeCuts([...cuts, [from, to]])}
}

/** What the draft handles describe over the stored edits: the trim, and the cut when one is marked. The map
 *  preview and the Cut button both use it, so Cut applies exactly what the preview shows. */
export function cutDraftEdits(stored: Edits | null, d: Draft, n: number): Edits | null {
  const trimmed = trimEdits(stored, d.start, d.end, n)
  return d.cutTo > d.cutFrom ? cutEdits(trimmed, d.cutFrom, d.cutTo, n) : trimmed
}

type LonLat = [number, number]
/** The lines of a track that stay and the ones the edits take away, as [lon, lat]. A removed run reaches
 *  the neighbouring kept point so the two colours join. */
export function splitKept(pieces: (number | null)[][][], edits: Edits | null): {kept: LonLat[][]; removed: LonLat[][]} {
  let base = 0
  const flat = pieces.map(p => { const r = p.map((_, j) => base + j); base += p.length; return r })
  const kept = new Set<number>()
  for (const [, run] of applyEdits(flat, edits)) for (const i of run) kept.add(i)
  const ll = (p: (number | null)[]): LonLat => [p[1] as number, p[0] as number]
  const keptLines = applyEdits(pieces, edits).map(([, run]) => run.map(ll))
  const removed: LonLat[][] = []
  flat.forEach((idx, source) => {
    let run: LonLat[] = []
    const flush = (next?: number) => {
      if (run.length === 0) return
      if (next !== undefined) run.push(ll(pieces[source][next]))
      if (run.length >= 2) removed.push(run)
      run = []
    }
    idx.forEach((i, j) => {
      if (kept.has(i)) { flush(j); return }
      if (run.length === 0 && j > 0 && kept.has(idx[j - 1])) run.push(ll(pieces[source][j - 1]))
      run.push(ll(pieces[source][j]))
    })
    flush()
  })
  return {kept: keptLines, removed}
}

export type TrackButton = 'accept' | 'addToMap' | 'bin' | 'restore'
export function trackButtons(row: TrackRow): TrackButton[] {
  if (row.state === 'bin') return ['restore']
  if (row.state === 'unsorted') return ['addToMap', 'bin']
  return row.checked ? ['bin'] : ['accept', 'bin']
}

export const BUTTON_TEXT = {
  accept: 'studio.accept', addToMap: 'studio.addToMap', bin: 'studio.bin', restore: 'studio.restore',
} as const satisfies Record<TrackButton, StringKey>

export const STATE_TEXT = {
  map: 'studio.state.map', checked: 'studio.state.checked', official: 'studio.state.official', unsorted: 'studio.state.unsorted', bin: 'studio.state.bin',
} as const satisfies Record<'map' | 'checked' | 'official' | 'unsorted' | 'bin', StringKey>

export const stateText = (row: TrackRow): StringKey =>
  row.state === 'map' && row.hidden ? 'studio.state.hidden' : row.state === 'map' && row.official ? STATE_TEXT.official : row.state === 'map' && row.checked ? STATE_TEXT.checked : STATE_TEXT[row.state]

export function metaFields(row: TrackRow): ('resort' | 'skier' | 'date')[] {
  return row.source === 'archive' ? ['resort', 'skier', 'date'] : ['resort']
}

const PROBLEM_TEXT = {
  in_bin: 'studio.err.in_bin', nothing_left: 'studio.err.nothing_left', bad_meta: 'studio.err.bad_meta', unknown_resort: 'studio.err.unknown_resort',
  not_editable: 'studio.notEditable', not_in_bin: 'studio.failed', bad_edits: 'studio.failed',
  too_many: 'studio.err.too_many', changed_since: 'studio.err.changed_since', gone: 'studio.err.gone', already_undone: 'studio.err.already_undone',
} as const satisfies Record<string, StringKey>

export function actionProblem(code: string | undefined): StringKey {
  return code !== undefined && Object.prototype.hasOwnProperty.call(PROBLEM_TEXT, code)
    ? PROBLEM_TEXT[code as keyof typeof PROBLEM_TEXT] : 'studio.failed'
}

export type ReportAction = 'hide' | 'restore' | 'accept' | 'dismiss'
/** What the server accepts for a report: a track (visitor's or archive) takes hide/restore/dismiss and, for a
 *  visitor's, official; a recorded run (already hidden) only restore or official. Slope sections have their own list. */
export function reportActions(report: StudioReport): ReportAction[] {
  if (report.kind === 'descent') return ['restore', 'accept']
  if (report.kind !== 'track') return []
  const archive = report.archive ?? !report.target.startsWith('day-')
  return [report.hidden ? 'restore' : 'hide', ...(archive ? [] : ['accept' as const]), 'dismiss']
}

export const REPORT_TEXT = {
  hide: 'reports.hide', restore: 'reports.restore', accept: 'studio.accept', dismiss: 'reports.dismiss',
} as const satisfies Record<ReportAction, StringKey>

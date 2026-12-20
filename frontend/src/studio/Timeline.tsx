// The timeline under the studio map: one lane of speed bars, red marks where the track jumps, the in and out
// handles of the trim, the selected range, and a scrub line that shows its point on the map. All positions are
// point indices; the pure parts (jumps, dragging, labels) are in timelineModel.
import {useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent} from 'react'
import {useLang} from '../i18n'
import type {Draft} from './trackTools'
import {
  cutJumpDraft, dragHandle, hasTimes, indexToX, nearJump, scrubLabel, speeds, xToIndex, type HandleKey, type TrackPoint,
} from './timelineModel'

/** At most this many bars; a longer track shows the fastest speed of each bar's points. */
const MAX_BARS = 240

interface Props {
  /** every point of the selected track, the stored pieces one after the other; none draws a placeholder */
  points: TrackPoint[]
  /** the jumps still in the track (liveJumps): the ones the saved edits take away are not here */
  jumpList: {from: number; to: number}[]
  /** what the saved trim and cuts take away, as flat index ranges: drawn grey on the lane */
  removed?: [number, number][]
  draft: Draft
  /** the handles can be moved (the file is editable) */
  editable: boolean
  /** dragging on the lane marks the selected range instead of scrubbing (the Cut tool; Shift does the same) */
  rangeDrag?: boolean
  /** a point to put the scrub line on from outside (N); the pointer moves it from there */
  scrub?: number | null
  /** the first point of the jump N went to */
  jump?: number | null
  onDraft: (d: Draft) => void
  onScrub: (index: number | null) => void
  /** "Cut this jump": cuts the jump out for good; the caller saves it (d is the draft holding the jump's points) */
  onCutJump: (jump: {from: number; to: number}, d: Draft) => void
}

const pct = (i: number, n: number) => `${indexToX(i, 100, n)}%`

function bars(v: number[], jumpFree: number): number[] {
  const step = Math.max(1, Math.ceil(v.length / MAX_BARS))
  const out: number[] = []
  for (let i = 0; i < v.length; i += step) out.push(Math.min(1, Math.max(...v.slice(i, i + step)) / jumpFree))
  return out
}

export function Timeline({points, jumpList, removed = [], draft, editable, rangeDrag = false, scrub = null, jump = null, onDraft, onScrub, onCutJump}: Props) {
  const {t} = useLang()
  const lane = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  const frame = useRef<number | null>(null)
  // The scrub line is this component's own state, so moving the pointer draws only the timeline; the parent hears
  // about it at most once a frame, to move the dot on the map.
  const [at, setAt] = useState<number | null>(scrub)
  /** where the pointer last was on the lane: the jump button stays on its jump while the pointer goes to it */
  const lastAt = useRef<number | null>(scrub)
  /** the last position told to the parent: its echo through `scrub` is not news */
  const told = useRef<number | null>(scrub)
  useEffect(() => {
    if (scrub === told.current) return
    told.current = scrub
    setAt(scrub); if (scrub !== null) lastAt.current = scrub
  }, [scrub])
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current) }, [])
  const n = points.length
  const v = useMemo(() => speeds(points), [points])
  const timed = useMemo(() => hasTimes(points), [points])
  const heights = useMemo(() => {
    // Bars are scaled to the fastest step that is not a jump; the jumps are the red marks.
    const jumpEnds = new Set(jumpList.map(j => j.to))
    let scale = 1
    v.forEach((s, i) => { if (!jumpEnds.has(i) && s > scale) scale = s })
    return bars(v, scale)
  }, [v, jumpList])
  if (n === 0) {
    return (
      <div className="flex h-full items-center justify-center border-t border-separator bg-surface-2 px-4">
        <p className="m-0 text-subhead text-ink-2">{t('studio.timeline.empty')}</p>
      </div>
    )
  }
  const list = jumpList
  const current = nearJump(list, jump, lastAt.current, Math.max(2, Math.round(n * 0.02)))
  const cj = current !== null ? list[current] : null
  const range = draft.cutTo > draft.cutFrom
  const scrubTo = (i: number | null) => {
    setAt(i)
    if (i !== null) lastAt.current = i
    if (i === null) { if (frame.current !== null) cancelAnimationFrame(frame.current); frame.current = null; told.current = null; onScrub(null); return }
    if (frame.current === null) frame.current = requestAnimationFrame(() => { frame.current = null; told.current = lastAt.current; onScrub(lastAt.current) })
  }

  const indexAt = (e: {clientX: number}) => {
    const r = lane.current!.getBoundingClientRect()
    return xToIndex(e.clientX - r.left, r.width, n)
  }
  const onLaneMove = (e: ReactPointerEvent) => {
    const i = indexAt(e)
    if (anchor.current !== null && editable) {
      const a = Math.min(anchor.current, i), b = Math.max(anchor.current, i)
      onDraft({...draft, cutFrom: Math.max(draft.start, a), cutTo: Math.min(draft.end, b)})
    }
    scrubTo(i)
  }
  const onLaneDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('[data-handle], button')) return
    if ((rangeDrag || e.shiftKey) && editable) {
      anchor.current = indexAt(e)
      e.currentTarget.setPointerCapture?.(e.pointerId)
      onDraft({...draft, cutFrom: anchor.current, cutTo: anchor.current})
    }
    scrubTo(indexAt(e))
  }
  const drag = (key: HandleKey) => ({
    onPointerDown: (e: ReactPointerEvent) => { e.stopPropagation(); e.currentTarget.setPointerCapture?.(e.pointerId) },
    onPointerMove: (e: ReactPointerEvent) => {
      if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) return
      const i = indexAt(e)
      onDraft(dragHandle(draft, key, i, n)); scrubTo(i)
    },
  })
  const handle = (key: HandleKey, label: string, cls: string) => (
    <div key={key} role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={draft[key]}
      data-handle={key} {...drag(key)}
      className={`absolute top-0 z-10 pointer-events-auto flex h-full w-6 -translate-x-1/2 cursor-ew-resize touch-none justify-center ${cls}`}
      style={{left: pct(draft[key], n)}}>
      <span className="h-full w-1 rounded bg-current"/>
    </div>
  )

  return (
    <div className="flex h-full flex-col gap-1 border-t border-separator bg-surface-2 px-6 pb-2 pt-1" aria-label={t('studio.timeline')} role="group">
      <div className="flex h-5 shrink-0 items-center justify-between text-footnote text-ink-2">
        <span>{t('studio.timeline')}{!timed && <> · <span>{t('studio.timeline.noTimes')}</span></>}</span>
        {at !== null && <span className="tabular-nums text-ink">{scrubLabel(points, at)}</span>}
      </div>
      <div className="relative min-h-0 flex-1">
        {cj && (
          <button type="button" onClick={() => onCutJump(cj, cutJumpDraft(draft, cj))} disabled={!editable}
            className="absolute -top-1 z-20 min-h-[32px] -translate-x-1/2 whitespace-nowrap rounded-btn border-0 bg-[#b3261e] px-3 text-footnote font-semibold text-white disabled:opacity-50"
            style={{left: `clamp(60px, ${pct(cj.from, n)}, calc(100% - 60px))`}}>
            {t('studio.timeline.cutJump')}
          </button>
        )}
        <div ref={lane} className="absolute inset-x-0 bottom-0 top-9 touch-none select-none overflow-hidden rounded bg-surface"
          onPointerDown={onLaneDown} onPointerMove={onLaneMove} onPointerUp={() => { anchor.current = null }}
          onPointerLeave={() => { if (anchor.current === null) scrubTo(null) }}>
          <div className="absolute inset-0 flex items-end">
            {heights.map((h, i) => (
              <span key={i} className="min-w-0 flex-1"
                style={{height: `${Math.max(4, h * 100)}%`, background: `hsl(${210 - h * 190}, 70%, ${48 - h * 8}%)`}}/>
            ))}
          </div>
          {removed.map(([a, b]) => <span key={a} data-removed className="pointer-events-none absolute inset-y-0 bg-[#8a8f98]/70"
            style={{left: pct(a, n), width: `${indexToX(b - a + 1, 100, n)}%`}}/>)}
          <span className="absolute inset-y-0 left-0 bg-black/45" style={{width: pct(draft.start, n)}}/>
          <span className="absolute inset-y-0 right-0 bg-black/45" style={{width: `${100 - indexToX(draft.end, 100, n)}%`}}/>
          {range && <span data-range className="absolute inset-y-0 bg-[#b3261e]/40 ring-1 ring-[#b3261e]"
            style={{left: pct(draft.cutFrom, n), width: `${indexToX(draft.cutTo - draft.cutFrom, 100, n)}%`}}/>}
          {list.map(j => (
            <span key={j.from} data-jump={j.from} className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[#e5261b]"
              style={{left: pct(j.from, n)}}/>
          ))}
          {at !== null && <span className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-ink" style={{left: pct(at, n)}}/>}
        </div>
        {editable && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 top-9">
            {handle('start', t('studio.trimStart'), 'text-[#1d73d8]')}
            {handle('end', t('studio.trimEnd'), 'text-[#1d73d8]')}
            {range && handle('cutFrom', t('studio.cut'), 'text-[#b3261e]')}
            {range && handle('cutTo', t('studio.cut'), 'text-[#b3261e]')}
          </div>
        )}
      </div>
    </div>
  )
}

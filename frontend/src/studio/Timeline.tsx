// The timeline under the studio map: one lane of speed bars, red marks where the track jumps, the in and out
// handles of the trim, the selected range, and a scrub line that shows its point on the map. All positions are
// point indices; the pure parts (jumps, dragging, labels) are in timelineModel.
import {useRef, type PointerEvent as ReactPointerEvent} from 'react'
import {useLang} from '../i18n'
import type {Draft} from './trackTools'
import {
  cutJumpDraft, dragHandle, hasTimes, indexToX, jumps, scrubLabel, speeds, xToIndex, type HandleKey, type TrackPoint,
} from './timelineModel'

/** At most this many bars; a longer track shows the fastest speed of each bar's points. */
const MAX_BARS = 240

interface Props {
  /** every point of the selected track, the stored pieces one after the other; none draws a placeholder */
  points: TrackPoint[]
  /** flat indices where a stored piece begins, so the joint between two pieces is not shown as a jump */
  pieceStarts?: number[]
  draft: Draft
  /** the handles can be moved (the file is editable) */
  editable: boolean
  /** dragging on the lane marks the selected range instead of scrubbing (the Cut tool; Shift does the same) */
  rangeDrag?: boolean
  /** the point the scrub line stands on */
  scrub?: number | null
  /** the jump (an index into the track's jumps) the view is on, set by N */
  jump?: number | null
  onDraft: (d: Draft) => void
  onScrub: (index: number | null) => void
  /** "Cut this jump": the draft now holds the jump's points; the caller decides what to do with it */
  onCutJump: (jump: {from: number; to: number}, d: Draft) => void
}

const pct = (i: number, n: number) => `${indexToX(i, 100, n)}%`

function bars(v: number[], jumpFree: number): number[] {
  const step = Math.max(1, Math.ceil(v.length / MAX_BARS))
  const out: number[] = []
  for (let i = 0; i < v.length; i += step) out.push(Math.min(1, Math.max(...v.slice(i, i + step)) / jumpFree))
  return out
}

export function Timeline({points, pieceStarts, draft, editable, rangeDrag = false, scrub = null, jump = null, onDraft, onScrub, onCutJump}: Props) {
  const {t} = useLang()
  const lane = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  const n = points.length
  if (n === 0) {
    return (
      <div className="flex h-full items-center justify-center border-t border-separator bg-surface-2 px-4">
        <p className="m-0 text-subhead text-ink-2">{t('studio.timeline.empty')}</p>
      </div>
    )
  }
  const v = speeds(points)
  const list = jumps(points, pieceStarts)
  const timed = hasTimes(points)
  // Bars are scaled to the fastest step that is not a jump; the jumps are the red marks.
  const scale = Math.max(1, ...v.filter((_, i) => !list.some(j => j.to === i)))
  const heights = bars(v, scale)
  const current = jump !== null && list[jump] ? jump : scrub !== null ? list.findIndex(j => j.from <= scrub && scrub <= j.to) : -1
  const cj = current >= 0 ? list[current] : null
  const range = draft.cutTo > draft.cutFrom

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
    onScrub(i)
  }
  const onLaneDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('[data-handle], button')) return
    if ((rangeDrag || e.shiftKey) && editable) {
      anchor.current = indexAt(e)
      e.currentTarget.setPointerCapture?.(e.pointerId)
      onDraft({...draft, cutFrom: anchor.current, cutTo: anchor.current})
    }
    onScrub(indexAt(e))
  }
  const drag = (key: HandleKey) => ({
    onPointerDown: (e: ReactPointerEvent) => { e.stopPropagation(); e.currentTarget.setPointerCapture?.(e.pointerId) },
    onPointerMove: (e: ReactPointerEvent) => {
      if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) return
      const i = indexAt(e)
      onDraft(dragHandle(draft, key, i, n)); onScrub(i)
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
        {scrub !== null && <span className="tabular-nums text-ink">{scrubLabel(points, scrub)}</span>}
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
          onPointerLeave={() => { if (anchor.current === null) onScrub(null) }}>
          <div className="absolute inset-0 flex items-end">
            {heights.map((h, i) => (
              <span key={i} className="min-w-0 flex-1"
                style={{height: `${Math.max(4, h * 100)}%`, background: `hsl(${210 - h * 190}, 70%, ${48 - h * 8}%)`}}/>
            ))}
          </div>
          <span className="absolute inset-y-0 left-0 bg-black/45" style={{width: pct(draft.start, n)}}/>
          <span className="absolute inset-y-0 right-0 bg-black/45" style={{width: `${100 - indexToX(draft.end, 100, n)}%`}}/>
          {range && <span data-range className="absolute inset-y-0 bg-[#b3261e]/40 ring-1 ring-[#b3261e]"
            style={{left: pct(draft.cutFrom, n), width: `${indexToX(draft.cutTo - draft.cutFrom, 100, n)}%`}}/>}
          {list.map(j => (
            <span key={j.from} data-jump={j.from} className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[#e5261b]"
              style={{left: pct(j.from, n)}}/>
          ))}
          {scrub !== null && <span className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-ink" style={{left: pct(scrub, n)}}/>}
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

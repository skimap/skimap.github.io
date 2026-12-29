// The timeline of the open file: the speed over the day as one outline, coloured by what it is (skiing, climbing, taken
// away, a jump). Its ends trim, a drag across the middle marks a part to cut out. All positions are point indices;
// what a drag means and what is drawn are in timelineModel.
import {useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent} from 'react'
import {useLang, type StringKey} from '../i18n'
import type {Draft} from './trackTools'
import {dragHandle, dragTo, grabAt, indexToX, laneBins, laneShapes, LANE_W, removedIn, xToIndex, type HandleKey, type TrackPoint} from './timelineModel'

/** How far from a handle a press still takes hold of it, and how far a drag must go to mark a part. */
const REACH_PX = 22
const LEAST_PX = 8
const NONE: [number, number][] = []

interface Props {
  /** every point of the open file, the stored pieces one after the other; none yet draws an empty lane */
  points: TrackPoint[]
  /** the jumps still in the track (liveJumps): the ones the saved edits take away are not here */
  jumpList: {from: number; to: number}[]
  /** the stretches the saved edits cut out, as flat index ranges */
  cuts?: [number, number][]
  draft: Draft
  editable: boolean
  /** a change is being saved: the handles stay, but do not move */
  busy?: boolean
  /** a point to put the scrub line on from outside (N); the pointer moves it from there */
  scrub?: number | null
  onDraft: (d: Draft) => void
  /** an end was moved and let go: the draft to save */
  onEnd: (d: Draft) => void
  onScrub: (index: number | null) => void
}

const pct = (i: number, n: number) => `${indexToX(i, 100, n)}%`
const LABEL = {start: 'studio.trimStart', end: 'studio.trimEnd', cutFrom: 'studio.cut', cutTo: 'studio.cut'} as const satisfies Record<HandleKey, StringKey>
const isEnd = (k: HandleKey | 'new') => k === 'start' || k === 'end'

export function Timeline({points, jumpList, cuts = NONE, draft, editable, busy = false, scrub = null, onDraft, onEnd, onScrub}: Props) {
  const {t} = useLang()
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{held: HandleKey | 'new'; from: number; before: Draft; now: Draft | null} | null>(null)
  /** the draft an arrow key made, saved when the key is let go */
  const keyed = useRef<Draft | null>(null)
  // The scrub line is this component's own state, so moving the pointer draws only the timeline; the parent hears
  // about it at most once a frame, to move the dot on the map.
  const [at, setAt] = useState<number | null>(scrub)
  const frame = useRef<number | null>(null)
  /** the last position told to the parent: its echo through `scrub` is not news */
  const told = useRef<number | null>(scrub)
  useEffect(() => { if (scrub !== told.current) { told.current = scrub; setAt(scrub) } }, [scrub])
  const stopFrame = () => { if (frame.current !== null) cancelAnimationFrame(frame.current); frame.current = null }
  useEffect(() => stopFrame, [])
  const scrubTo = (i: number | null) => {
    setAt(i)
    stopFrame()
    frame.current = requestAnimationFrame(() => { frame.current = null; told.current = i; onScrub(i) })
  }

  const n = points.length
  const gone = useMemo(() => removedIn(cuts, draft.start, draft.end, n), [cuts, draft.start, draft.end, n])
  const bins = useMemo(() => laneBins(points, jumpList), [points, jumpList])
  const shapes = useMemo(() => laneShapes(bins, gone), [bins, gone])
  const live = editable && n > 1
  const width = () => track.current!.getBoundingClientRect().width
  const reach = (px: number) => width() > 0 ? px / width() * (n - 1) : 0
  const indexAt = (e: {clientX: number}) => {
    const r = track.current!.getBoundingClientRect()
    return xToIndex(e.clientX - r.left, r.width, n)
  }

  const onDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 || n === 0) return
    const i = indexAt(e)
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (live && !busy) drag.current = {held: grabAt(draft, i, reach(REACH_PX)), from: i, before: draft, now: null}
    scrubTo(i)
  }
  const onMove = (e: ReactPointerEvent) => {
    if (n === 0) return
    const i = indexAt(e), d = drag.current
    if (d) {
      const next = dragTo(d.before, d.held, d.from, i, n, reach(LEAST_PX))
      if (next && (d.held === 'new' || d.now || i !== d.from)) { d.now = next; onDraft(next) }
    }
    if (d || e.pointerType !== 'touch') scrubTo(i)
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (d?.now && isEnd(d.held) && (d.now.start !== d.before.start || d.now.end !== d.before.end)) onEnd(d.now)
  }
  const onCancel = () => {
    const d = drag.current
    drag.current = null
    if (d?.now) onDraft(d.before)
  }
  const onKeyDown = (key: HandleKey) => (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
    if (by === 0 || busy) return
    e.preventDefault(); e.stopPropagation()
    const from = keyed.current ?? draft
    const next = dragHandle(from, key, from[key] + by * (e.shiftKey ? 10 : 1), n)
    keyed.current = next
    onDraft(next); scrubTo(next[key])
  }
  const onKeyUp = (key: HandleKey) => () => {
    const d = keyed.current
    keyed.current = null
    if (d && isEnd(key)) onEnd(d)
  }

  const range = draft.cutTo > draft.cutFrom
  const handle = (key: HandleKey) => (
    <span key={key} role="slider" tabIndex={0} aria-label={t(LABEL[key])} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={draft[key]}
      data-handle={key} onKeyDown={onKeyDown(key)} onKeyUp={onKeyUp(key)} onBlur={onKeyUp(key)}
      className={`absolute -inset-y-1 grid w-3.5 -translate-x-1/2 place-items-center rounded-full border-2 border-on-accent shadow-control outline-none focus-visible:ring-2 focus-visible:ring-accent-text ${isEnd(key) ? 'bg-accent' : 'bg-danger'}`}
      style={{left: pct(draft[key], n)}}>
      <span className="h-[18px] w-0.5 rounded-full bg-on-accent"/>
    </span>
  )
  const nearEnd = (i: number) => indexToX(Math.min(Math.abs(i - draft.start), Math.abs(i - draft.end)), 100, n) < 1

  return (
    <div role="group" aria-label={t('studio.timeline')} data-testid="lane" data-own-drag="" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
      onPointerLeave={() => { if (!drag.current) scrubTo(null) }}
      className={`relative touch-none select-none px-2.5 py-1 ${live ? 'cursor-crosshair' : ''}`}>
      <div ref={track} data-track className="relative h-[72px] md:h-[76px]">
        <svg aria-hidden="true" viewBox={`0 0 ${LANE_W} 100`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full rounded-sm bg-surface-2">
          <path d={shapes.gone} className="fill-ink-3 opacity-20"/>
          <path d={shapes.lift} className="fill-ink-3 opacity-50"/>
          <path d={shapes.ski} className="fill-accent"/>
          <path d={shapes.jump} className="fill-danger"/>
        </svg>
        {jumpList.map(j => <span key={j.from} data-jump={j.from} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-danger" style={{left: pct(j.from, n)}}/>)}
        {range && <span data-range className="absolute inset-y-0 bg-danger opacity-25" style={{left: pct(draft.cutFrom, n), width: pct(draft.cutTo - draft.cutFrom, n)}}/>}
        {at !== null && n > 0 && !(live && nearEnd(at)) && <span data-scrub className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-ink" style={{left: pct(at, n)}}/>}
        {live && range && (['cutFrom', 'cutTo'] as const).map(handle)}
        {live && (['start', 'end'] as const).map(handle)}
      </div>
    </div>
  )
}

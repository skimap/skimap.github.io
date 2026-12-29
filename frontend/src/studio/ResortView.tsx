// One resort, as a fixed four-zone layout that never scrolls: the action bar on top, the tool rail on the
// left, the map in the centre with the changes the build has not drawn yet, the file list on the right.
import {useEffect, useMemo, useRef, useState} from 'react'
import type {Feature, FeatureCollection, MultiPolygon, Polygon} from 'geojson'
import {format, useLang, type StringKey} from '../i18n'
import {formatDate, loadDescentStats, type DescentStats} from '../map/descents'
import {tileUrl, type Manifest} from '../map/manifest'
import {adminAction, adminTrack} from '../day/client'
import {personLabel} from '../day/person'
import {
  decide, studioBatch, studioDecisions, studioResort, studioTrack, trackAction, undo,
  type BatchAction, type DecisionRow, type Edits, type ResortData, type StudioReport, type TrackRow,
} from './api'
import {ActionBar, applies, callFor, targetsOf} from './ActionBar'
import {loadPublishedStats, type StudioData, type StudioSegment} from './data'
import type {SegmentStats} from '../map/segments'
import {boundsOf, hiddenDescentsFor, isPending, previewLines, previewRows, todoGroups, type TodoGroups} from './preview'
import {SegmentPanelView, type SegChange} from './SegmentPanel'
import {decisionFor, type SegTodoItem} from './segTodo'
import {afterUndo, pushUndo} from './undoStack'
import {decideBody, hiddenSections, mapShapes, segState, statsFor} from './segTools'
import {handleKey, type Action} from './shortcuts'
import {cleanRows, filterRows, flatten, groupRows, moveSelection, nextAfter, pruneSelection, trackName, visibleOrder, type Filter, type Row} from './listModel'
import {ToolOptions, ToolRail, toolOf, type Tool} from './ToolRail'
import {CleanDialog} from './CleanDialog'
import {TrackList} from './TrackList'
import {PickCard} from './PickCard'
import {descentTrackIds} from './pickTracks'
import StudioMap from './StudioMap'
import {TrackPanelView, type MetaBody} from './TrackPanel'
import type {ResortTowns} from './resortTowns'
import {
  actionProblem, cutDraftEdits, draftFor, moveHandle, nearestIndex, trimEdits, type Draft, type ReportAction,
} from './trackTools'
import {Timeline} from './Timeline'
import {liveJumps, nextJump, removedFlat, trackFocusCollection} from './timelineModel'

export type TodoItem =
  | {kind: 'track'; row: TrackRow}
  | {kind: 'report'; report: StudioReport}
  | {kind: 'segment'; item: SegTodoItem}

/** What a report in the to-do opens: the track panel (a recorded run opens its ski day's), or a slope section. */
export function reportOpens(r: StudioReport): {track: string} | {seg: string} | null {
  if (r.kind === 'track') return {track: r.track ?? r.target}
  if (r.kind === 'descent') return r.track ? {track: r.track} : null
  if (r.kind === 'segment') return {seg: r.target}
  return null
}

/** A stable key for an item, to mark the selected one. */
export function itemKey(i: TodoItem): string {
  switch (i.kind) {
    case 'track': return `t:${i.row.id}`
    case 'report': return `r:${i.report.kind}:${i.report.target}`
    default: return `s:${i.item.seg ?? 'decision:' + i.item.decision}`
  }
}

const REASON_TEXT = {
  reported: 'studio.reason.reported', drift: 'studio.reason.drift', low: 'studio.reason.low',
} as const satisfies Record<SegTodoItem['reason'], StringKey>

interface ListProps {
  groups: TodoGroups
  selected: string | null
  /** changes waiting for the nightly build */
  pending: number
  /** the resort's track rows, to name a report by its ski day */
  tracks?: TrackRow[]
  onSelect: (item: TodoItem) => void
  t?: (key: StringKey) => string
}

export function TodoListView({groups, selected, pending, tracks, onSelect, t: tProp}: ListProps) {
  const lang = useLang()
  const t = tProp ?? lang.t
  const Group = ({title, items}: {title: StringKey; items: {item: TodoItem; label: string; note?: string}[]}) => (
    <section className="mt-3">
      <h2 className="m-0 text-headline font-semibold text-ink">{t(title)} <span className="tabular-nums text-ink-2">{items.length}</span></h2>
      {items.length === 0
        ? <p className="m-0 mt-1 text-subhead text-ink-2">{t('studio.nothing')}</p>
        : (
          <ul className="m-0 mt-1 list-none p-0">
            {items.map(({item, label, note}) => {
              const key = itemKey(item)
              return (
                <li key={key}>
                  <button type="button" onClick={() => onSelect(item)} aria-current={key === selected ? 'true' : undefined}
                    className={`min-h-[44px] w-full rounded-btn px-2 py-1 text-left text-body text-ink ${key === selected ? 'bg-accent-soft font-semibold' : ''}`}>
                    <span className="block break-words">{label}</span>
                    {note && <span className="block text-footnote text-ink-2">{note}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
    </section>
  )
  const trackLabel = (row: TrackRow) => row.source === 'day'
    ? format(t('studio.item.day'), {name: trackName(row, t), date: (row.added && formatDate(row.added.slice(0, 10), lang.lang)) || row.added || ''})
    : row.label ?? row.id
  // A report reads like its track's row; with no row, a plain "Ski day" / "Recorded run", never the raw id.
  const reportLabel = (r: StudioReport) => {
    if (r.kind === 'segment') return r.target
    const row = tracks?.find(x => x.id === (r.track ?? r.target))
    return row ? trackLabel(row) : personLabel(r.person, t) ?? t(r.kind === 'descent' ? 'reports.descent' : 'reports.track')
  }
  return (
    <div className="p-3">
      {pending > 0 && <p className="m-0 rounded-btn bg-accent-soft p-2 text-subhead text-ink">{t('studio.pending')}</p>}
      <Group title="studio.col.new" items={groups.new.map(row => ({item: {kind: 'track', row}, label: trackLabel(row), note: t('studio.item.unchecked')}))}/>
      <Group title="studio.col.reports" items={groups.reports.map(report => ({item: {kind: 'report', report}, label: reportLabel(report)}))}/>
      <Group title="studio.col.unsorted" items={groups.unsorted.map(row => ({item: {kind: 'track', row}, label: trackLabel(row)}))}/>
      <Group title="studio.col.segments" items={groups.segments.map(item => ({item: {kind: 'segment', item},
        label: item.seg ?? item.decision ?? '—', note: t(REASON_TEXT[item.reason])}))}/>
    </div>
  )
}

/** The slope sections waiting for review (changed, low on data or reported): a collapsible group above the files. */
export function SectionsList({items, onOpen, t: tProp}: {items: SegTodoItem[]; onOpen: (item: SegTodoItem) => void; t?: (key: StringKey) => string}) {
  const lang = useLang()
  const t = tProp ?? lang.t
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  return (
    <section className="shrink-0 border-b border-separator">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)}
        className="flex min-h-[32px] w-full items-center gap-2 border-0 bg-surface-2 px-2 text-left text-footnote font-semibold text-ink">
        <span aria-hidden="true" className="w-3 text-ink-2">{open ? '▾' : '▸'}</span>
        <span className="min-w-0 flex-1 truncate">{t('studio.sections.title')}</span>
        <span className="tabular-nums text-ink-2">{items.length}</span>
      </button>
      {open && (
        <ul className="m-0 max-h-40 list-none overflow-y-auto p-0">
          {items.map(item => (
            <li key={item.seg ?? `decision:${item.decision}`}>
              <button type="button" onClick={() => onOpen(item)}
                className="flex min-h-[32px] w-full items-center gap-2 border-0 bg-transparent px-4 text-left text-footnote text-ink">
                <span className="min-w-0 flex-1 truncate">{item.seg ?? item.decision ?? '—'}</span>
                <span className="shrink-0 text-ink-2">{t(REASON_TEXT[item.reason])}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

type Shape = Polygon | MultiPolygon
const asCollection = (features: Feature[]): FeatureCollection => ({type: 'FeatureCollection', features})
const shapeFeature = (geometry: Shape): Feature => ({type: 'Feature', properties: {}, geometry})

interface Props {
  token: string
  manifest: Manifest
  data: StudioData
  decisions: DecisionRow[]
  /** every waiting slope section; this view keeps the ones of its resort */
  segItems: SegTodoItem[]
  builtIso: string
  resort: string | null
  /** every open report (the section's reasons come from here) */
  reports: StudioReport[]
  /** every resort name, for the details form */
  resortNames: string[]
  /** the towns near the resorts, for the details form */
  towns: ResortTowns
  /** a decision changed on the server: the whole list, so the to-do and the map shapes follow */
  onDecisions: (decisions: DecisionRow[]) => void
  /** a track or report changed on the server: reload the counts */
  onChanged: () => void
  onBack: () => void
}

/** The selected track with its stored points, what the panel works on. */
interface Selection { row: TrackRow; pieces: (number | null)[][][]; editable: boolean }

/** The bar's action as the server names it. */
const SERVER_ACTION = {approve: 'accept', bin: 'bin', hide: 'hide', official: 'official', unofficial: 'unofficial'} as const satisfies Record<string, BatchAction>
type BarAction = keyof typeof SERVER_ACTION
const BATCH_TEXT = {
  accept: 'studio.batch.accept', bin: 'studio.batch.bin', hide: 'studio.batch.hide', official: 'studio.batch.official',
  unofficial: 'studio.batch.unofficial',
} as const satisfies Record<BatchAction, StringKey>
const BATCH_MAX = 500
/** The body of the edits request for "Cut this jump", or null when the draft does not cover exactly that jump's stretch. */
export function jumpCutBody(stored: Edits | null, j: {from: number; to: number}, d: Draft, total: number): {edits: Edits | null} | null {
  if (!(d.cutTo > d.cutFrom && d.cutFrom >= j.from && d.cutTo <= j.to)) return null
  return {edits: cutDraftEdits(stored, d, total)}
}
/** Undo is offered after a change only when the server logged it (else it would revert an older change);
 *  the same test as pushUndo's, so a null log counts as not logged. */
export const cutUndoable = (r: {log?: number | null}): boolean => typeof r.log === 'number'
/** The log row a change answered with, when it did. */
const logOf = (data: unknown): number | undefined => {
  const log = (data as {log?: unknown} | null | undefined)?.log
  return typeof log === 'number' ? log : undefined
}

export default function ResortView({token, manifest, data, decisions, segItems, builtIso, resort, resortNames, towns, reports, onDecisions, onChanged, onBack}: Props) {
  const {t, lang} = useLang()
  const [loaded, setLoaded] = useState<ResortData | 'failed' | null>(null)
  const [stats, setStats] = useState<DescentStats[] | null>(null)
  const [published, setPublished] = useState<Record<string, SegmentStats> | null>(null)
  const [statsFailed, setStatsFailed] = useState(false)
  const [points, setPoints] = useState<Map<string, number[][][]>>(new Map())
  const [tool, setTool] = useState<Tool>('select')
  const [filter, setFilter] = useState<Filter>('new')
  const [query, setQuery] = useState('')
  const [rawIds, setIds] = useState<ReadonlySet<string>>(new Set())
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /** the notice is about a batch, so it offers Undo */
  const [undoable, setUndoable] = useState(false)
  const [cleanOpen, setCleanOpen] = useState(false)
  /** the queue ran past the last file of the list */
  const [queueEnd, setQueueEnd] = useState(false)
  /** the log rows of this editor's own changes, newest last: Undo takes the top one */
  const [undoStack, setUndoStack] = useState<number[]>([])
  const [selSeg, setSelSeg] = useState<string | null>(null)
  const [focus, setFocus] = useState<FeatureCollection | null>(null)
  const [fit, setFit] = useState<[number, number, number, number] | null>(null)
  const [sel, setSel] = useState<Selection | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  /** the point the timeline's scrub line stands on, and the jump N is on (an index into the track's jumps) */
  const [scrub, setScrub] = useState<number | null>(null)
  const [jumpFrom, setJumpFrom] = useState<number | null>(null)
  /** the tracks under the last map click, when more than one, and the pick list entry under the pointer */
  const [overlap, setOverlap] = useState<string[]>([])
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [problem, setProblem] = useState<StringKey | null>(null)
  const asked = useRef(0)
  const rows = loaded && loaded !== 'failed' ? loaded.tracks : null

  useEffect(() => {
    let live = true
    setLoaded(null)
    void studioResort(resort, token).then(r => { if (live) setLoaded(r.ok ? r.data : 'failed') })
    return () => { live = false }
  }, [resort, token])

  useEffect(() => {
    let live = true
    setStats(null); setStatsFailed(false)
    loadDescentStats(tileUrl(manifest, 'descents')).then(m => { if (live) setStats([...m.values()]) })
      .catch(e => { console.error(e); if (live) setStatsFailed(true) })
    return () => { live = false }
  }, [manifest])

  useEffect(() => {
    let live = true
    void loadPublishedStats(manifest).then(m => { if (live) setPublished(m) })
    return () => { live = false }
  }, [manifest])

  const pending = rows ? rows.filter(r => isPending(r, builtIso)).length : 0

  // The map opens on everything of the resort; a reload after a change leaves the view where it is.
  const opened = useRef(false)
  useEffect(() => {
    if (!rows || opened.current) return
    opened.current = true
    setFit(boundsOf(rows, segItems.filter(i => i.resort === resort).flatMap(i => {
      const s = i.seg !== null ? data.segments[i.seg]?.shape : decisions.find(d => d.id === i.decision)?.shape
      return s ? [s] : []
    })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])

  // The unpublished lines: points of the pending rows that need drawing, kept by row and change time.
  // Nothing is fetched while the stats load; if they fail, only edited rows can be told from the published map.
  const fetched = useRef(new Map<string, Promise<number[][][] | null>>())
  const wanted = useMemo(() => rows && (stats !== null || statsFailed) ? previewRows(rows, stats, builtIso) : [],
    [rows, stats, statsFailed, builtIso])
  useEffect(() => {
    let live = true
    void Promise.all(wanted.map(async (row): Promise<[string, number[][][]] | null> => {
      const key = `${row.id}:${row.changed}`
      let p = fetched.current.get(key)
      if (!p) {
        p = studioTrack(row.id, token).then(r => r.ok ? r.data.pieces as number[][][] : null)
        fetched.current.set(key, p)
      }
      const pieces = await p
      return pieces ? [row.id, pieces] : null
    })).then(done => { if (live) setPoints(new Map(done.flatMap(d => d ? [d] : []))) })
    return () => { live = false }
  }, [wanted, token])
  const hiddenDescents = useMemo(() => rows ? hiddenDescentsFor(rows, stats ?? [], builtIso, new Set(points.keys())) : [],
    [rows, stats, builtIso, points])
  const preview = useMemo(() => previewLines(wanted.flatMap(row => {
    const pieces = points.get(row.id)
    return pieces ? [{row, pieces}] : []
  })), [wanted, points])

  const show = (shape: Shape | null, seg: string | null = null) => {
    setSelSeg(seg); asked.current++
    setSel(null); setDraft(null); setProblem(null); setNotice(null)
    setFocus(shape ? asCollection([shapeFeature(shape)]) : null)
    setFit(shape ? boundsOf([], [shape]) : null)
  }
  const loadSelection = async (id: string, refit: boolean) => {
    const mine = ++asked.current
    const r = await studioTrack(id, token)
    if (mine !== asked.current) return
    if (!r.ok) { setSel(null); setDraft(null); setFocus(null); return }
    const pieces = r.data.pieces as (number | null)[][][]
    setSel({row: r.data.row, pieces, editable: r.data.editable})
    setDraft(draftFor(r.data.row.edits, pieces.reduce((n, p) => n + p.length, 0)))
    setFocus(null)
    // An unsorted file with no points draws nothing and keeps the view.
    if (refit) setFit(boundsOf([r.data.row], []))
  }
  const showTrack = (id: string) => {
    setSelSeg(null); setProblem(null); setNotice(null)
    setSel(null); setDraft(null); setFocus(null)
    return loadSelection(id, true)
  }
  // What the panel draws: the track in its steepness colours, outlined amber; the parts the draft would take away grey, outlined red.
  const total = sel ? sel.pieces.reduce((n, p) => n + p.length, 0) : 0
  const trackFocus = useMemo((): FeatureCollection | null => {
    if (!sel || !draft) return null
    const edits = cutDraftEdits(sel.row.edits, draft, total)
    return trackFocusCollection(sel.pieces, edits, sel.row.id)
  }, [sel, draft, total])

  /** Read the resort, the counts and the open track again after a change. */
  const reload = async (id: string | null) => {
    const [again] = await Promise.all([studioResort(resort, token), id !== null ? loadSelection(id, false) : Promise.resolve()])
    if (again.ok) setLoaded(again.data)
    onChanged()
  }
  /** Run a change on the server, then reload the resort, the counts and the selected track. */
  const change = async (id: string, run: () => Promise<{ok: true; data?: unknown} | {ok: false; code?: string}>): Promise<false | {log: number | undefined}> => {
    setBusy(true); setProblem(null); setNotice(null)
    const r = await run()
    if (!r.ok) { setProblem(actionProblem(r.code)); setBusy(false); return false }
    for (const key of [...fetched.current.keys()]) if (key.startsWith(`${id}:`)) fetched.current.delete(key)
    const log = logOf(r.data)
    setUndoStack(st => pushUndo(st, log))
    setJumpFrom(null)
    await reload(id)
    setBusy(false)
    return {log}
  }
  const selId = sel?.row.id ?? null
  useEffect(() => { setScrub(null); setJumpFrom(null) }, [selId])
  // The timeline works on every point of the track, the stored pieces one after the other (the draft's indices).
  const flat = useMemo(() => sel ? sel.pieces.flat() : [], [sel])
  const pieceStarts = useMemo(() => sel ? sel.pieces.map((_, k) => sel.pieces.slice(0, k).reduce((n, p) => n + p.length, 0)).slice(1) : [], [sel])
  // What the saved trim and cuts take away is greyed on the lane, and the jumps inside it are not offered.
  const savedRemoved = useMemo(() => sel ? removedFlat(sel.pieces, sel.row.edits) : [], [sel])
  const jumpList = useMemo(() => liveJumps(flat, pieceStarts, savedRemoved), [flat, pieceStarts, savedRemoved])
  const scrubAt = useMemo((): [number, number] | null => {
    const p = scrub !== null ? flat[scrub] : undefined
    return p ? [p[1] as number, p[0] as number] : null
  }, [flat, scrub])
  const send = (action: 'edits' | 'meta', extra: Record<string, unknown> = {}) => selId !== null
    ? change(selId, () => trackAction(selId, action, extra, token)) : Promise.resolve()
  /** Saves the details; a file given to another resort leaves this list, so the strip says where it went. */
  const saveMeta = async (body: MetaBody) => {
    const before = sel?.row.resort ?? null
    const r = await send('meta', body)
    if (r && body.resort && body.resort !== before) setNotice(format(t('studio.movedTo'), {name: body.resort}))
  }
  const onReport = (r: StudioReport, action: ReportAction) => selId === null ? Promise.resolve() : change(selId, () =>
    r.kind === 'descent' ? adminAction(r.target, action as 'restore' | 'accept', token) : adminTrack(r.target, action, token))
  const onPoint = (at: [number, number]) => {
    if (sel?.editable && (tool === 'trim' || tool === 'cut')) { const i = nearestIndex(sel.pieces, at); setDraft(d => d && moveHandle(d, i)) }
  }
  /** The selected range (Delete, or the Cut strip's button): cut out for good, as the draft shows it. */
  const cutRange = () => { if (sel && draft) void cutWith({edits: cutDraftEdits(sel.row.edits, draft, total)}) }
  /** Save a cut, then say so; the Undo of the notice takes it back. */
  const cutWith = async (body: {edits: Edits | null}) => {
    const r = await send('edits', body)
    if (r) { setNotice(t('studio.cutDone')); setUndoable(cutUndoable(r)) }
  }
  /** "Cut this jump" on the timeline: the jump is cut out at once, no second press. */
  const cutJump = (j: {from: number; to: number}, d: Draft) => {
    const body = sel?.editable && !busy ? jumpCutBody(sel.row.edits, j, d, total) : null
    if (body) void cutWith(body)
  }
  const reportsHere = sel && loaded && loaded !== 'failed'
    ? loaded.reports.filter(r => (r.kind === 'track' || r.kind === 'descent') && r.track === sel.row.id) : []

  // The list's rows: the resort's files, each marked when an open report is about it.
  const listRows = useMemo((): Row[] => {
    if (!loaded || loaded === 'failed') return []
    const reported = new Set(loaded.reports.flatMap(r => (r.kind === 'track' || r.kind === 'descent') && r.track ? [r.track] : []))
    return loaded.tracks.map(r => ({...r, reported: reported.has(r.id), km: r.km ?? null}))
  }, [loaded])
  /** The selection as the list shows it: files the chip or the search hides are not selected, so no action or count reaches them. */
  const ids = useMemo(() => pruneSelection(listRows, rawIds, filter, query), [listRows, rawIds, filter, query])
  const trackOf = useMemo(() => descentTrackIds(stats ?? [], listRows), [stats, listRows])
  const pickRows = useMemo(() => overlap.flatMap(id => listRows.find(r => r.id === id) ?? []), [overlap, listRows])
  const currentRow = listRows.find(r => r.id === currentId) ?? null

  const sectionItems = useMemo(() => loaded && loaded !== 'failed' ? todoGroups(loaded, segItems, resort).segments : [],
    [loaded, segItems, resort])
  const onList = (next: Set<string>, current: string | null) => {
    setIds(next); setCurrentId(current); setQueueEnd(false)
    if (current === currentId) return
    if (current === null) { asked.current++; setSelSeg(null); setSel(null); setDraft(null); setFocus(null); setProblem(null); return }
    void showTrack(current)
  }
  /** A click on the map found these tracks: the one at `index` is selected, and several are listed to choose from. */
  const onPick = (found: string[], index: number) => {
    setOverlap(found.length > 1 ? found : []); setHoverId(null)
    if (found.length > 0) onList(new Set([found[index]]), found[index])
  }
  const openSection = (item: SegTodoItem) => {
    onList(new Set(), null)
    setTool('section')
    show(item.seg !== null ? data.segments[item.seg]?.shape ?? null : decisions.find(d => d.id === item.decision)?.shape ?? null, item.seg)
  }
  /** J and K: the next or previous file in the order of the list. */
  const step = (by: 1 | -1) => {
    const order = visibleOrder(flatten(groupRows(filterRows(listRows, filter, query))))
    const r = moveSelection(order, currentId, currentId, by, false)
    if (r) onList(r.ids, r.current)
  }

  /** Approve, Bin, Hide, Official or Unofficial on the selection: one file calls its own action, more are one batch. */
  const runBar = async (a: BarAction) => {
    const action = SERVER_ACTION[a]
    const targets = targetsOf(listRows, [...ids], currentRow).filter(r => applies(a, r))
    if (targets.length === 0) return
    if (targets.length > BATCH_MAX) { setProblem(actionProblem('too_many')); return }
    if (callFor(a, targets.length) === 'track') {
      const id = targets[0].id
      // The queue: the file after this one in the list as it is now; at the end nothing opens and the list says so.
      const order = visibleOrder(flatten(groupRows(filterRows(listRows, filter, query))))
      const next = nextAfter(order, id)
      if (await change(id, () => trackAction(id, action as 'accept' | 'bin', {}, token))) {
        onList(next === null ? new Set() : new Set([next]), next)
        if (next === null) setQueueEnd(true)
      }
      return
    }
    await runBatch(targets.map(x => x.id), action)
  }
  /** One batch on these files: one call, one log row, a notice with how many went through and how many were skipped. */
  const runBatch = async (batchIds: string[], action: BatchAction) => {
    setBusy(true); setProblem(null); setNotice(null)
    const r = await studioBatch(token, batchIds, action)
    if (!r.ok) { setProblem(actionProblem(r.code)); setBusy(false); return }
    const done = r.data.results.filter(x => x.ok).length
    setNotice(format(t(BATCH_TEXT[action]), {n: done, m: r.data.results.length - done}))
    setUndoable(r.data.log !== null)
    setUndoStack(st => pushUndo(st, r.data.log))
    for (const key of [...fetched.current.keys()]) if (batchIds.some(x => key.startsWith(`${x}:`))) fetched.current.delete(key)
    await reload(currentId)
    setBusy(false)
  }
  const cleanList = useMemo(() => cleanRows(listRows), [listRows])
  const approveClean = (batchIds: string[]) => { setCleanOpen(false); void runBatch(batchIds, 'accept') }
  const doUndo = async () => {
    const top = undoStack[undoStack.length - 1]
    if (top === undefined) return
    setBusy(true); setProblem(null); setNotice(null)
    const r = await undo(top, token)
    setUndoStack(st => afterUndo(st, r.ok ? 'ok' : r.code ?? String(r.status)))
    if (!r.ok) { setProblem(actionProblem(r.code)); setBusy(false); return }
    fetched.current.clear()
    setUndoable(false)
    setNotice(t('studio.undone'))
    const [list] = await Promise.all([studioDecisions(token), reload(currentId)])
    if (list.ok) onDecisions(list.data.decisions)
    setBusy(false)
  }

  const shapes = useMemo(() => mapShapes(data, decisions, manifest.version, manifest.segments),
    [data, decisions, manifest.version, manifest.segments])
  const hiddenSegments = useMemo(() => hiddenSections(decisions, manifest.version, manifest.segments),
    [decisions, manifest.version, manifest.segments])

  // A section: its decision and its open report. After a change the decisions (and, for a report, the resort) are read again.
  const segEntry = selSeg !== null ? data.segments[selSeg] ?? null : null
  const segReport = selSeg !== null ? reports.find(r => r.kind === 'segment' && r.target === selSeg) ?? null : null
  const segDecision = selSeg !== null ? decisionFor(selSeg, data, decisions, manifest.version, manifest.segments) : null
  const segChange = async (run: () => Promise<{ok: true; data?: unknown} | {ok: false; code?: string}>) => {
    setBusy(true); setProblem(null); setNotice(null)
    const r = await run()
    if (!r.ok) { setProblem('studio.failed'); setBusy(false); return }
    const list = await studioDecisions(token)
    if (list.ok) onDecisions(list.data.decisions)
    onChanged()
    setUndoStack(st => pushUndo(st, logOf(r.data)))
    setBusy(false)
  }
  const onDecide = (seg: string, entry: StudioSegment, change: SegChange) =>
    segChange(() => decide(decideBody(seg, entry, manifest.version,
      decisionFor(seg, data, decisions, manifest.version, manifest.segments), change), token))
  const sectionOpen = selSeg !== null && segEntry !== null
  const sectionHidden = segState(segDecision) === 'hidden'

  const onAction = (a: Action) => {
    if (busy) return
    if (cleanOpen) { if (a === 'clear') setCleanOpen(false); return }
    const picked = toolOf(a)
    if (picked) { setTool(picked); return }
    switch (a) {
      case 'clear':
        if (overlap.length > 0) { setOverlap([]); setHoverId(null) } else onList(new Set(), null)
        break
      case 'next': case 'prev': if (!sectionOpen) step(a === 'next' ? 1 : -1); break
      case 'undo': void doUndo(); break
      case 'nextJump': {
        const here = jumpList.findIndex(j => j.from === jumpFrom)
        const i = nextJump(jumpList, here < 0 ? null : here, scrub)
        if (i !== null) { setJumpFrom(jumpList[i].from); setScrub(jumpList[i].from) }
        break
      }
      case 'cutRange': if (sel?.editable && draft && draft.cutTo > draft.cutFrom) cutRange(); break
      case 'approve': case 'hide':
        if (sectionOpen && selSeg !== null && segEntry) void onDecide(selSeg, segEntry, a === 'approve' ? {accept: true} : {hide: !sectionHidden})
        else void runBar(a)
        break
      case 'bin': case 'official': case 'unofficial': if (!sectionOpen) void runBar(a); break
    }
  }
  // The shortcuts are read at the window; the latest handler is kept in a ref so the listener is added once.
  const latest = useRef(onAction)
  latest.current = onAction
  useEffect(() => {
    const on = (e: KeyboardEvent) => handleKey(e, a => latest.current(a))
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const hasEdits = (sel?.row.edits?.keep ?? null) !== null || (sel?.row.edits?.cuts.length ?? 0) > 0

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col md:grid md:h-full md:grid-cols-[56px_minmax(0,1fr)_380px] md:grid-rows-[auto_auto_minmax(0,1fr)_170px]">
      <div className="md:col-span-3">
        <ActionBar selection={[...ids]} rows={listRows} current={currentRow} busy={busy} title={resort ?? t('studio.unknownResort')}
          count={listRows.length} canUndo={undoStack.length > 0} cleanCount={cleanList.length} section={sectionOpen ? {hidden: sectionHidden} : null}
          onBack={onBack} onClean={() => setCleanOpen(true)} onAction={onAction}/>
      </div>
      <div className="md:row-span-3 md:row-start-2"><ToolRail tool={tool} onTool={setTool}/></div>
      <div className="md:col-start-2 md:row-start-2">
        <ToolOptions tool={tool} editable={!!sel?.editable && sel.pieces.length > 0} draft={draft} hasEdits={hasEdits} busy={busy}
          notice={notice ?? (pending > 0 ? t('studio.pending') : null)} onUndo={notice && undoable ? () => void doUndo() : undefined} problem={problem ? t(problem) : null}
          onSaveTrim={() => sel && draft && void send('edits', {edits: trimEdits(sel.row.edits, draft.start, draft.end, total)})}
          onCut={cutRange}
          onClearEdits={() => void send('edits', {edits: null})}
          onCancel={() => sel && setDraft(draftFor(sel.row.edits, total))}/>
      </div>
      <div className="relative min-h-[50vh] md:col-start-2 md:row-start-3 md:min-h-0">
        <StudioMap manifest={manifest} lang={lang} hiddenDescents={hiddenDescents} hiddenSegments={hiddenSegments} preview={preview} focus={trackFocus ?? focus} scrub={scrubAt}
          hiddenShapes={shapes.hidden} editedShapes={shapes.edited} fit={fit}
          pick={tool === 'select'} trackOf={trackOf} hoverId={hoverId} onPick={onPick}
          onSegment={id => show(data.segments[id]?.shape ?? null, id)} onPoint={onPoint}/>
        {tool === 'select' && pickRows.length > 1 && (
          <PickCard rows={pickRows} current={currentId} onHover={setHoverId} onChoose={id => onList(new Set([id]), id)}/>
        )}
      </div>
      <div className="h-[170px] shrink-0 md:col-start-2 md:row-start-4 md:h-auto">
        <Timeline points={flat} jumpList={jumpList} removed={savedRemoved} draft={draft ?? {start: 0, end: 0, cutFrom: 0, cutTo: 0}}
          editable={!!sel?.editable && !!draft && !busy} rangeDrag={tool === 'cut'} scrub={scrub} jump={jumpFrom}
          onDraft={setDraft} onScrub={setScrub}
          onCutJump={cutJump}/>
      </div>
      <aside className="flex min-h-0 flex-col border-separator md:col-start-3 md:row-span-3 md:row-start-2 md:border-l">
        {loaded === 'failed' && <p role="alert" className="m-3 text-body text-danger">{t('studio.loadFailed')}</p>}
        <SectionsList items={sectionItems} onOpen={openSection}/>
        {queueEnd && (
          <p role="status" className="m-0 flex shrink-0 items-center gap-2 border-b border-separator bg-accent-soft px-3 py-2 text-subhead text-ink">
            <span className="min-w-0 flex-1">{t('studio.queue.end')}</span>
            <button type="button" onClick={() => { setFilter('all'); setIds(pruneSelection(listRows, ids, 'all', query)); setQueueEnd(false) }}
              className="min-h-[28px] border-0 bg-transparent px-1 text-subhead font-semibold text-accent-text">{t('studio.queue.all')}</button>
          </p>
        )}
        <div className="min-h-[50vh] flex-1 md:min-h-0">
          <TrackList rows={listRows} filter={filter} query={query} selected={ids} current={currentId}
            onFilter={f => { setFilter(f); setIds(pruneSelection(listRows, ids, f, query)); setQueueEnd(false) }}
            onQuery={q => { setQuery(q); setIds(pruneSelection(listRows, ids, filter, q)) }} onSelect={onList}/>
        </div>
        {(sel && draft || sectionOpen) && (
          <div className="max-h-[40%] shrink-0 overflow-y-auto border-t border-separator">
            {sel && draft && selSeg === null && (
              <TrackPanelView row={sel.row} pieces={sel.pieces} editable={sel.editable} draft={draft} reports={reportsHere}
                resorts={resortNames} towns={towns} busy={busy} problem={null} tool={tool} onDraft={setDraft}
                onMeta={(body: MetaBody) => void saveMeta(body)} onReport={(r, a) => void onReport(r, a)}/>
            )}
            {selSeg !== null && segEntry && (
              <SegmentPanelView seg={selSeg} entry={segEntry} stats={statsFor(published, selSeg, segEntry)}
                decision={segDecision} reported={segReport} busy={busy} problem={null}
                onDecide={change => void onDecide(selSeg, segEntry, change)}
                onDismissReport={() => void segChange(() => adminAction(selSeg, 'restore', token))}/>
            )}
          </div>
        )}
      </aside>
      {cleanOpen && <CleanDialog rows={cleanList} busy={busy} onConfirm={approveClean} onCancel={() => setCleanOpen(false)}/>}
    </div>
  )
}

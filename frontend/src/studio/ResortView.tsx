// One resort: the map over the whole view, the list of files or slope sections beside it (a sheet from the bottom on a
// phone), and one card at the bottom for what is open, with everything that can be done to it.
import {useEffect, useMemo, useRef, useState} from 'react'
import type {Feature, FeatureCollection, MultiPolygon, Polygon} from 'geojson'
import {format, useLang, type StringKey} from '../i18n'
import {loadDescentStats, type DescentStats} from '../map/descents'
import {tileUrl, type Manifest} from '../map/manifest'
import {percentText, type SegmentStats} from '../map/segments'
import {adminAction, adminTrack} from '../day/client'
import {BackIcon} from '../ui/icons'
import {Segmented} from '../ui/Segmented'
import {
  decide, studioBatch, studioDecisions, studioRemoved, studioResort, studioTrack, trackAction, undo,
  type BatchAction, type DecisionRow, type Edits, type Removed, type ResortData, type StudioReport, type TrackRow,
} from './api'
import {loadPublishedStats, type StudioData, type StudioSegment} from './data'
import type {MetaBody} from './DetailsForm'
import {HeadButton, Notice} from './dock'
import {applies, callFor, markOf, SERVER_ACTION, showSteps, targetsOf} from './fileActions'
import {FileCard, SeveralCard, type CardAction} from './FileCard'
import {filterCounts, filterRows, flatten, groupFiles, moveSelection, nextAfter, pruneSelection, visibleOrder, type Filter, type Row} from './listModel'
import {PickCard} from './PickCard'
import {PullSheet, type SheetSize} from './PullSheet'
import {descentTrackIds} from './pickTracks'
import {boundsOf, hiddenDescentsFor, isPending, previewLines, previewRows, todoGroups} from './preview'
import {removedLines} from './removedParts'
import type {ResortTowns} from './resortTowns'
import {SectionCard, SectionList, type SegChange, type SegDid} from './SectionCard'
import {decisionFor, type SegTodoItem} from './segTodo'
import {decideBody, hiddenSections, mapShapes, sectionName, sectionParts, segState, statsFor} from './segTools'
import {handleKey, type Action} from './shortcuts'
import StudioMap, {type Padding} from './StudioMap'
import {cutJumpDraft, dragTo, grabAt, liveJumps, nextJump, removedFlat, trackFocusCollection, type TrackPoint} from './timelineModel'
import {TrackList} from './TrackList'
import {actionProblem, cutDraftEdits, draftFor, nearestIndex, trimEdits, type Draft, type ReportAction} from './trackTools'
import {afterUndo, pushUndo, type UndoEntry} from './undoStack'
import {useWide} from './useWide'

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
  /** open the first thing to do at once (the Start button of the first page) */
  start?: boolean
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

const BATCH_TEXT = {
  accept: 'studio.batch.accept', bin: 'studio.batch.bin', hide: 'studio.batch.hide', official: 'studio.batch.official',
  unofficial: 'studio.batch.unofficial',
} as const satisfies Record<BatchAction, StringKey>
const DID_TEXT = {
  approve: 'studio.did.accept', bin: 'studio.did.bin', hide: 'studio.did.hide', show: 'studio.did.show', official: 'studio.did.official', unofficial: 'studio.did.unofficial',
} as const satisfies Record<CardAction, StringKey>
const REPORT_DID = {
  hide: 'studio.act.report_hide', restore: 'studio.act.report_restore', accept: 'studio.act.report_accept', dismiss: 'studio.act.report_dismiss',
} as const satisfies Record<ReportAction, StringKey>
const SEG_DID = {
  accept: 'studio.sec.did.accept', hide: 'studio.sec.did.hide', show: 'studio.sec.did.show', save: 'studio.sec.did.save', clear: 'studio.sec.did.clear',
} as const satisfies Record<SegDid, StringKey>
/** After these the file is done with, and the next one opens. */
const DONE = new Set<CardAction>(['approve', 'bin', 'hide'])
const BATCH_MAX = 500
/** The width of the list on a laptop with its margins, where the card and the free part of the map begin. */
const LIST_W = 408
/** The body of the edits request for "Cut this jump", or null when the draft does not cover exactly that jump's stretch. */
export function jumpCutBody(stored: Edits | null, j: {from: number; to: number}, d: Draft, total: number): {edits: Edits | null} | null {
  if (!(d.cutTo > d.cutFrom && d.cutFrom >= j.from && d.cutTo <= j.to)) return null
  return {edits: cutDraftEdits(stored, d, total)}
}
/** Undo is offered after a change only when the server logged it (else it would revert an older change);
 *  the same test as pushUndo's, so a null log counts as not logged. */
export const cutUndoable = (r: {log?: UndoEntry | null}): boolean => r.log !== null && r.log !== undefined
/** The log row a change answered with, when it did. */
const logOf = (data: unknown): number | undefined => {
  const log = (data as {log?: unknown} | null | undefined)?.log
  return typeof log === 'number' ? log : undefined
}

const NO_JUMPS: {from: number; to: number}[] = []
const NO_IDS: ReadonlySet<string> = new Set()
const NO_DRAFT: Draft = {start: 0, end: 0, cutFrom: 0, cutTo: 0}

export default function ResortView({token, manifest, data, decisions, segItems, builtIso, resort, start, resortNames, towns, reports, onDecisions, onChanged, onBack}: Props) {
  const {t, lang} = useLang()
  const [loaded, setLoaded] = useState<ResortData | 'failed' | null>(null)
  const [stats, setStats] = useState<DescentStats[] | null>(null)
  const [published, setPublished] = useState<Record<string, SegmentStats> | null>(null)
  const [statsFailed, setStatsFailed] = useState(false)
  const [points, setPoints] = useState<Map<string, number[][][]>>(new Map())
  const wide = useWide()
  const [tab, setTab] = useState<'files' | 'sections'>('files')
  const [filter, setFilter] = useState<Filter>('todo')
  const [query, setQuery] = useState('')
  /** the ticked files */
  const [rawIds, setIds] = useState<ReadonlySet<string>>(NO_IDS)
  /** the files the card is about: they stay in the list until another one is opened, even when a change takes them out of the chip */
  const [keep, setKeep] = useState<ReadonlySet<string>>(NO_IDS)
  /** files are being ticked: the card is about all of them, not about the one opened last */
  const [ticking, setTicking] = useState(false)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const currentRef = useRef<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /** the notice is about a change that can be taken back */
  const [undoable, setUndoable] = useState(false)
  /** the log rows of this editor's own changes, newest last: Undo takes the top one */
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([])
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
  /** the switch for what the cleaning took off a ski day: it stays as it is from file to file */
  const [showRemoved, setShowRemoved] = useState(false)
  const [removed, setRemoved] = useState<Removed | null>(null)
  const [part, setPart] = useState<number | null>(null)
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
    const [again] = await Promise.all([studioResort(resort, token),
      id !== null && currentRef.current === id ? loadSelection(id, false) : Promise.resolve()])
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
  // Asked again after every change of the file: a part that was put back is no longer among them.
  useEffect(() => {
    let live = true
    setRemoved(null); setPart(null)
    if (showRemoved && sel?.row.source === 'day') {
      void studioRemoved(sel.row.id, token).then(r => {
        if (!live) return
        if (r.ok) setRemoved(r.data); else { setRemoved({removed: [], private: false}); setProblem('studio.removed.failed') }
      })
    }
    return () => { live = false }
  }, [showRemoved, sel, token])
  /** While they are drawn, a tap on the map chooses one of them and never moves the trim: that is saved at once. */
  const removedFocus = useMemo(() => removed && removedLines(removed.removed, part), [removed, part])
  const putBack = async () => {
    const span = part !== null ? removed?.removed[part]?.span : undefined
    if (!span || selId === null || busy) return
    const r = await change(selId, () => trackAction(selId, 'put_back', {span}, token))
    if (r) tell(t('studio.act.put_back'), r)
  }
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
  /** Say what happened, with Undo when the server logged it. */
  const tell = (text: string, r: {log?: UndoEntry | null}) => { setNotice(text); setUndoable(cutUndoable(r)) }
  /** Saves the details; a file given to another resort leaves this list, so the notice says where it went. */
  const saveMeta = async (body: MetaBody) => {
    const moved = body.resort && body.resort !== (sel?.row.resort ?? null) ? body.resort : null
    const r = await send('meta', body)
    if (!r) return
    if (moved) onList(new Set(), null)
    tell(moved ? format(t('studio.movedTo'), {name: moved}) : t('studio.did.meta'), r)
  }
  const onReport = async (report: StudioReport, action: ReportAction) => {
    if (selId === null) return
    const r = await change(selId, () => report.kind === 'descent'
      ? adminAction(report.target, action as 'restore' | 'accept', token) : adminTrack(report.target, action, token))
    if (r) tell(t(REPORT_DID[action]), r)
  }
  /** Save the trim and the cuts of the open file. When the server refuses them the handles go back. */
  const saveEdits = async (edits: Edits | null, text: StringKey, marked?: Draft) => {
    if (!sel) return
    const {id, edits: before} = sel.row
    const r = await send('edits', {edits})
    if (currentRef.current !== id) return
    if (!r) { setDraft(draftFor(before, total)); return }
    // A part marked for cutting out is still marked after an end was moved.
    if (marked && marked.cutTo > marked.cutFrom) setDraft(d => d && {...d, cutFrom: marked.cutFrom, cutTo: marked.cutTo})
    tell(t(text), r)
  }
  const saveTrim = (d: Draft) => { if (sel) void saveEdits(trimEdits(sel.row.edits, d.start, d.end, total), 'studio.did.trim', d) }
  const marked = !!draft && draft.cutTo > draft.cutFrom
  /** The marked part (Delete, or the card's button): cut out for good, as the map shows it. */
  const cutRange = () => { if (sel?.editable && draft && marked && !busy) void saveEdits(cutDraftEdits(sel.row.edits, draft, total), 'studio.cutDone') }
  const dropCut = () => setDraft(d => d && {...d, cutFrom: d.start, cutTo: d.start})
  /** "Cut the jump": it is cut out at once, no second press. */
  const cutJump = (j: {from: number; to: number}) => {
    const body = sel?.editable && draft && !busy ? jumpCutBody(sel.row.edits, j, cutJumpDraft(draft, j), total) : null
    if (body) void saveEdits(body.edits, 'studio.did.jump')
  }
  /** A click on the open file's line moves the nearest end there, or the nearest edge of the marked part. */
  const onPoint = (at: [number, number]) => {
    if (!sel?.editable || !draft || busy) return
    const i = nearestIndex(sel.pieces, at), held = grabAt(draft, i, Infinity)
    const next = dragTo(draft, held, i, i, total, 0)
    if (!next) return
    setDraft(next); setScrub(i)
    if ((held === 'start' || held === 'end') && (next.start !== draft.start || next.end !== draft.end)) saveTrim(next)
  }
  const reportsHere = sel && loaded && loaded !== 'failed'
    ? loaded.reports.filter(r => (r.kind === 'track' || r.kind === 'descent') && r.track === sel.row.id) : []

  // The list's rows: the resort's files, each marked when an open report is about it.
  const listRows = useMemo((): Row[] => {
    if (!loaded || loaded === 'failed') return []
    const reported = new Set(loaded.reports.flatMap(r => (r.kind === 'track' || r.kind === 'descent') && r.track ? [r.track] : []))
    return loaded.tracks.map(r => ({...r, reported: reported.has(r.id), km: r.km ?? null}))
  }, [loaded])
  const counts = useMemo(() => filterCounts(listRows), [listRows])
  /** The selection as the list shows it: files the chip or the search hides are not selected, so no action or count reaches them. */
  const ids = useMemo(() => pruneSelection(listRows, rawIds, filter, query, keep), [listRows, rawIds, filter, query, keep])
  const trackOf = useMemo(() => descentTrackIds(stats ?? [], listRows), [stats, listRows])
  const pickRows = useMemo(() => overlap.flatMap(id => listRows.find(r => r.id === id) ?? []), [overlap, listRows])
  const currentRow = listRows.find(r => r.id === currentId) ?? null

  const parts = useMemo(() => sectionParts(data, published, resort), [data, published, resort])
  // Within each reason in the order of the names, so that run 2 comes before run 10 and its parts follow each other.
  const sectionItems = useMemo(() => {
    if (!loaded || loaded === 'failed') return []
    const names = new Intl.Collator(lang, {numeric: true})
    const rank = {reported: 0, drift: 1, low: 2}, runOf = (seg: string | null) => seg !== null ? published?.[seg]?.run ?? '' : ''
    return [...todoGroups(loaded, segItems, resort).segments].sort((a, b) => rank[a.reason] - rank[b.reason]
      || Number(runOf(a.seg) === '') - Number(runOf(b.seg) === '') || names.compare(runOf(a.seg), runOf(b.seg))
      || (parts.get(a.seg ?? '') ?? 0) - (parts.get(b.seg ?? '') ?? 0))
  }, [loaded, segItems, resort, published, parts, lang])
  const onList = (next: Set<string>, picked: string | null, several = false) => {
    const current = several && next.size === 0 ? null : picked
    setIds(several ? next : NO_IDS); setTicking(several && next.size > 0); setCurrentId(current)
    // Only what the list shows is kept: a file picked on the map that the chip leaves out does not turn up in it.
    setKeep(new Set((several ? [...next] : current === null ? [] : [current]).filter(id => order.includes(id))))
    currentRef.current = current
    if (current === currentId) return
    if (current === null) { asked.current++; setSelSeg(null); setSel(null); setDraft(null); setFocus(null); setProblem(null); setNotice(null); return }
    void showTrack(current)
  }
  /** A click on the map found these tracks: the one at `index` is selected, and several are listed to choose from. */
  const onPick = (found: string[], index: number) => {
    setOverlap(found.length > 1 ? found : []); setHoverId(null)
    if (found.length > 0) onList(new Set([found[index]]), found[index])
  }
  const openSection = (item: SegTodoItem) => {
    onList(new Set(), null)
    show(item.seg !== null ? data.segments[item.seg]?.shape ?? null : decisions.find(d => d.id === item.decision)?.shape ?? null, item.seg)
  }
  // The map opens on everything of the resort; a reload after a change leaves the view where it is.
  const opened = useRef(false)
  useEffect(() => {
    if (!rows || opened.current) return
    opened.current = true
    setFit(boundsOf(rows, segItems.filter(i => i.resort === resort).flatMap(i => {
      const s = i.seg !== null ? data.segments[i.seg]?.shape : decisions.find(d => d.id === i.decision)?.shape
      return s ? [s] : []
    })))
    // The list opens on what there is to do, else on all files.
    const to: Filter = counts.todo > 0 ? 'todo' : 'all'
    setFilter(to)
    if (!start) return
    const section = to === 'all' ? sectionItems.find(i => i.reason === 'reported' && i.seg !== null) : undefined
    const id = visibleOrder(flatten(groupFiles(filterRows(listRows, to, ''), to)))[0]
    if (section) { setTab('sections'); openSection(section) } else if (id !== undefined && to !== 'all') onList(new Set([id]), id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows])

  const order = useMemo(() => visibleOrder(flatten(groupFiles(filterRows(listRows, filter, query, keep), filter))), [listRows, filter, query, keep])
  /** Another chip or search: ticks on files it hides are dropped, and what was kept goes where it belongs. */
  const refine = (f: Filter, q: string) => {
    const left = pruneSelection(listRows, ids, f, q)
    setFilter(f); setQuery(q); setKeep(NO_IDS); setIds(left)
    if (ticking && left.size === 0) onList(new Set(), null)
  }
  /** J and K, and the card's arrows: the next or previous file in the order of the list. */
  const step = (by: 1 | -1) => {
    const r = moveSelection(order, currentId, currentId, by, false)
    if (r) onList(r.ids, r.current)
  }

  const ticked = useMemo(() => ticking ? targetsOf(listRows, [...ids], null) : [], [ticking, listRows, ids])
  const openRow = ticking ? null : currentRow
  /** What a button of the card, or its key, does to the open file or to the ticked ones. */
  const act = async (a: CardAction) => {
    if (openRow === null) { if (a !== 'show') await actOnTicked(a); return }
    const id = openRow.id
    if (a !== 'show' && !applies(a, openRow)) return
    // The queue: the file after this one in the list as it is now; at the end nothing opens.
    const next = nextAfter(order, id)
    let logs: UndoEntry[]
    if (a !== 'show' && callFor(a, 1) === 'track') {
      const r = await change(id, () => trackAction(id, SERVER_ACTION[a] as 'accept' | 'bin', {}, token))
      if (!r) return
      logs = r.log === undefined ? [] : [r.log]
    } else {
      const r = await runBatch((a === 'show' ? showSteps(openRow) : [SERVER_ACTION[a]]).map(action => ({ids: [id], action})))
      if (!r) return
      logs = r.logs
    }
    if (DONE.has(a) && currentRef.current === id) onList(new Set(), next)
    tell(t(DID_TEXT[a]), {log: logs[0]})
  }
  const actOnTicked = async (a: Exclude<CardAction, 'show'>) => {
    const targets = ticked.filter(r => applies(a, r))
    if (targets.length > 0 && await changeMany(targets.map(x => x.id), a) && DONE.has(a)) setIdsDone()
  }
  const setIdsDone = () => { setIds(NO_IDS); setKeep(NO_IDS); setTicking(false); setCurrentId(null); currentRef.current = null; asked.current++; setSel(null); setDraft(null) }
  /** "Approve all" of the group with nothing wrong. A file that is open or ticked and goes with it is done with. */
  const approveAll = async (all: string[]) => {
    if (await changeMany(all, 'approve') && (ticking ? [...ids] : [currentRef.current ?? '']).some(id => all.includes(id))) setIdsDone()
  }
  /** One action on several files, with how many went through and how many were skipped in the notice. */
  const changeMany = async (many: string[], a: Exclude<CardAction, 'show'>): Promise<boolean> => {
    const action = SERVER_ACTION[a]
    const steps = Array.from({length: Math.ceil(many.length / BATCH_MAX)}, (_, i) => ({ids: many.slice(i * BATCH_MAX, (i + 1) * BATCH_MAX), action}))
    const r = await runBatch(steps)
    if (!r) return false
    const text = r.done === 1 ? t(DID_TEXT[a]) : format(t(BATCH_TEXT[action]), {n: r.done})
    tell(r.skipped > 0 ? format(t('studio.batch.skipped'), {text, m: r.skipped}) : text, {log: r.logs[0]})
    return true
  }
  /** Batches one after the other, undone together: one call and one log row each. */
  const runBatch = async (steps: {ids: string[]; action: BatchAction}[]): Promise<false | {done: number; skipped: number; logs: number[]}> => {
    setBusy(true); setProblem(null); setNotice(null)
    const logs: number[] = []
    let done = 0, skipped = 0, failed: string | undefined | null = null
    for (const step of steps) {
      const r = await studioBatch(token, step.ids, step.action)
      if (!r.ok) { failed = r.code; break }
      const ok = r.data.results.filter(x => x.ok).length
      done += ok; skipped += r.data.results.length - ok
      if (r.data.log !== null) logs.push(r.data.log)
    }
    setUndoStack(st => pushUndo(st, logs))
    if (failed !== null) { setProblem(actionProblem(failed)); if (logs.length === 0) { setBusy(false); return false } }
    for (const key of [...fetched.current.keys()]) if (steps.some(st => st.ids.some(x => key.startsWith(`${x}:`)))) fetched.current.delete(key)
    await reload(currentRef.current)
    setBusy(false)
    return failed === null && {done, skipped, logs}
  }
  const doUndo = async () => {
    const top = undoStack[undoStack.length - 1]
    if (top === undefined) return
    setBusy(true); setProblem(null); setNotice(null)
    let r = await undo(Array.isArray(top) ? top[top.length - 1] : top, token)
    if (Array.isArray(top)) for (const log of top.slice(0, -1).reverse()) if (r.ok) r = await undo(log, token)
    setUndoStack(st => afterUndo(st, r.ok ? 'ok' : r.code ?? String(r.status)))
    if (!r.ok) { setProblem(actionProblem(r.code)); setBusy(false); return }
    fetched.current.clear()
    setUndoable(false)
    setNotice(t('studio.undone'))
    const [list] = await Promise.all([studioDecisions(token), reload(currentRef.current)])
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
  const segReason = selSeg !== null ? sectionItems.find(i => i.seg === selSeg)?.reason ?? null : null
  const aboutSection = (seg: string | null) => {
    const entry = seg !== null ? data.segments[seg] : undefined
    const st = seg !== null && entry ? statsFor(published, seg, entry) : null
    return {name: sectionName(st?.run, seg !== null ? parts.get(seg) : undefined, t), signed: st?.signed ?? null, max: st ? percentText(st.max, st.rough) : ''}
  }
  const segChange = async (text: StringKey, run: () => Promise<{ok: true; data?: unknown} | {ok: false; code?: string}>): Promise<boolean> => {
    setBusy(true); setProblem(null); setNotice(null)
    const r = await run()
    if (!r.ok) { setProblem('studio.failed'); setBusy(false); return false }
    const list = await studioDecisions(token)
    if (list.ok) onDecisions(list.data.decisions)
    onChanged()
    const log = logOf(r.data)
    setUndoStack(st => pushUndo(st, log))
    setBusy(false)
    tell(t(text), {log})
    return true
  }
  /** Decide about the open section. After Approve and Hide the next waiting one opens. */
  const onDecide = async (seg: string, entry: StudioSegment, change: SegChange, did: SegDid) => {
    const at = sectionItems.findIndex(i => i.seg === seg)
    const next = sectionItems.slice(at + 1).find(i => i.seg !== null) ?? null
    const ok = await segChange(SEG_DID[did], () => decide(decideBody(seg, entry, manifest.version,
      decisionFor(seg, data, decisions, manifest.version, manifest.segments), change), token))
    if (!ok || at < 0 || (did !== 'accept' && did !== 'hide')) return
    const said = t(SEG_DID[did])
    if (next) openSection(next); else show(null)
    setNotice(said)
  }
  const sectionOpen = selSeg !== null && segEntry !== null
  const sectionHidden = segState(segDecision) === 'hidden'
  const openTab = (to: 'files' | 'sections') => { if (to !== tab) { setTab(to); setOverlap([]); setHoverId(null); onList(new Set(), null); show(null) } }

  const onAction = (a: Action) => {
    if (busy) return
    switch (a) {
      case 'clear':
        if (marked) dropCut()
        else if (part !== null) setPart(null)
        else if (overlap.length > 0) { setOverlap([]); setHoverId(null) } else if (selSeg !== null) show(null); else onList(new Set(), null)
        break
      case 'sections': openTab(tab === 'files' ? 'sections' : 'files'); break
      case 'next': case 'prev': if (tab === 'files') step(a === 'next' ? 1 : -1); break
      case 'undo': void doUndo(); break
      case 'nextJump': {
        const here = jumpList.findIndex(j => j.from === jumpFrom)
        const i = nextJump(jumpList, here < 0 ? null : here, scrub)
        if (i !== null) { setJumpFrom(jumpList[i].from); setScrub(jumpList[i].from) }
        break
      }
      case 'cutRange': cutRange(); break
      case 'approve': case 'hide':
        if (sectionOpen && selSeg !== null && segEntry) void onDecide(selSeg, segEntry, a === 'approve' ? {accept: true} : {hide: !sectionHidden}, a === 'approve' ? 'accept' : sectionHidden ? 'show' : 'hide')
        else void act(a === 'hide' && openRow?.hidden ? 'show' : a)
        break
      case 'official': if (!sectionOpen) void act(markOf(openRow ? [openRow] : ticked) ? 'unofficial' : 'official'); break
      case 'bin': case 'unofficial': if (!sectionOpen) void act(a); break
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

  // How high the card is: the map keeps what is open clear of it, and on a phone the list ends above it.
  const card = useRef<HTMLDivElement>(null)
  const [cardH, setCardH] = useState(0)
  useEffect(() => {
    const el = card.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (!el.querySelector('[data-moving]')) setCardH(el.offsetHeight) }) // on its way it tells by itself
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const cardOpen = openRow !== null || sectionOpen
  /** On a phone the sheets pull small: their sizes, and how much of the map the list covers. Its large size
   *  is for reading, so the map stays as it was. */
  const [cardSize, setCardSize] = useState<SheetSize>('medium')
  const [listSize, setListSize] = useState<SheetSize>('medium')
  const [listH, setListH] = useState(0)
  const pull = {size: cardSize, onSize: setCardSize, onRest: setCardH}
  const tall = ticking || query !== '', wasTall = useRef(tall)
  useEffect(() => {
    if (wasTall.current !== tall) setListSize(tall ? 'large' : 'medium')
    wasTall.current = tall
  }, [tall])
  const padding = (): Padding => {
    const h = card.current?.querySelector('[data-moving]') ? cardH : card.current?.offsetHeight ?? 0
    if (wide) return {top: 40, right: 40, left: LIST_W + 24, bottom: h > 0 ? h + 40 : 40}
    return {top: 24, right: 24, left: 24, bottom: 24 + Math.max(h, cardOpen ? 0 : listH)}
  }
  const at = openRow ? order.indexOf(openRow.id) : -1
  const mine = sel !== null && sel.row.id === openRow?.id ? sel : null
  const lit = useMemo(() => hoverId !== null ? [hoverId] : ticking ? [...ids] : [], [hoverId, ticking, ids])
  const title = resort ?? t('studio.unknownResort')

  const listHead = (
    <div className="flex shrink-0 items-center gap-0.5 pb-1.5 pl-1 pr-4 md:pt-2.5">
      <HeadButton label={t('studio.bar.back')} onClick={onBack}><BackIcon size={24}/></HeadButton>
      <h1 className="m-0 min-w-0 flex-1 truncate text-title font-bold">{title}</h1>
    </div>
  )
  const listBody = (
    <>
      {/* While files are ticked on a phone the card takes the bottom, so the list gets this room. */}
      <div className={`shrink-0 px-4 pb-2.5 ${!wide && ticking ? 'hidden' : ''}`}>
        <Segmented label={title} value={tab} onChange={openTab} options={[
          {value: 'files', label: `${t('studio.list.files')} ${counts.todo}`}, {value: 'sections', label: `${t('studio.sections.tab')} ${sectionItems.length}`}]}/>
      </div>
      {pending > 0 && (wide || !ticking) && <p className="m-0 shrink-0 px-4 pb-2 text-footnote text-ink-2">{t('studio.pending')}</p>}
      {loaded === 'failed' && <p role="alert" className="m-0 px-4 pb-3 text-body text-danger">{t('studio.loadFailed')}</p>}
      {tab === 'sections' ? <SectionList items={sectionItems} current={selSeg} about={aboutSection} onOpen={openSection}/> : (
        <div className="flex min-h-0 flex-1 flex-col">
          {rows && <TrackList rows={listRows} filter={filter} query={query} selected={ids} keep={keep} current={currentId} wide={wide} busy={busy}
            onFilter={f => refine(f, query)} onQuery={q => refine(filter, q)} onSelect={onList} onApproveAll={all => void approveAll(all)} onBack={onBack}/>}
        </div>
      )}
    </>
  )

  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      <StudioMap manifest={manifest} lang={lang} hiddenDescents={hiddenDescents} hiddenSegments={hiddenSegments} preview={preview} focus={trackFocus ?? focus} scrub={scrubAt}
        hiddenShapes={shapes.hidden} editedShapes={shapes.edited} fit={fit} padding={padding} refit={wide ? 0 : cardOpen ? cardH : Math.max(cardH, listH)}
        pick={tab === 'files'} edit={!!mine?.editable && !removedFocus} trackOf={trackOf} lit={lit} onPick={onPick}
        onSegment={id => { onList(new Set(), null); show(data.segments[id]?.shape ?? null, id) }} onPoint={onPoint} removed={mine ? removedFocus : null} onRemoved={setPart}/>
      {tab === 'files' && pickRows.length > 1 && (
        <PickCard rows={pickRows} current={currentId} onHover={setHoverId} onChoose={id => onList(new Set([id]), id)}/>
      )}

      {wide ? (
        <aside aria-label={title} className="absolute bottom-4 left-4 top-4 flex w-[376px] flex-col overflow-hidden rounded-sheet bg-surface shadow-[0_6px_24px_var(--scrim-shadow)]">
          {listHead}
          {listBody}
        </aside>
      ) : (
        <PullSheet as="aside" label={title} half fill={query !== ''} size={listSize} onSize={setListSize} below={cardOpen ? 0 : cardH} className={cardOpen ? 'invisible' : ''}
          onRest={(h, size) => { if (size !== 'large') setListH(h) }} head={listHead}>
          {listBody}
        </PullSheet>
      )}

      <div className={`pointer-events-none absolute bottom-0 right-0 flex flex-col items-center gap-2.5 ${wide ? 'mb-4 mr-4' : ''}`} data-pull-with=""
        // A small list is lower than the notice: the notice goes above it.
        style={{left: wide ? LIST_W : 0, marginBottom: !wide && !cardOpen && !ticking && listSize === 'small' ? listH : undefined}}>
        {(problem || notice) && (
          <div className="flex max-w-full justify-center px-3">
            <Notice text={problem ? t(problem) : notice!} problem={!!problem} busy={busy} onUndo={!problem && undoable && undoStack.length > 0 ? () => void doUndo() : undefined}
              onClose={() => { setProblem(null); setNotice(null) }}/>
          </div>
        )}
        <div ref={card} className={`w-full ${openRow ? 'max-w-[1080px]' : 'max-w-[760px]'}`}>
          {openRow && (
            <FileCard key={openRow.id} row={openRow} place={at < 0 ? null : {n: at + 1, of: order.length}} wide={wide} busy={busy} pull={pull} reports={reportsHere}
              resorts={resortNames} towns={towns} points={mine ? flat as TrackPoint[] : null} jumpList={mine ? jumpList : NO_JUMPS} draft={mine && draft ? draft : NO_DRAFT}
              editable={!!mine?.editable && total > 1} scrub={scrub} jump={jumpFrom}
              showRemoved={showRemoved} removed={mine ? removed : null} part={part} onShowRemoved={setShowRemoved} onPart={setPart} onPutBack={() => void putBack()}
              onAction={a => void act(a)} onReport={(r, a) => void onReport(r, a)} onMeta={body => void saveMeta(body)}
              onDraft={setDraft} onEnd={saveTrim} onScrub={setScrub} onCut={cutRange} onDropCut={dropCut} onCutJump={cutJump}
              onReset={() => void saveEdits(null, 'studio.did.reset')}
              onPrev={() => step(-1)} onNext={() => step(1)} onClose={() => onList(new Set(), null)}/>
          )}
          {ticked.length > 0 && <SeveralCard rows={ticked} wide={wide} busy={busy} onAction={a => void act(a)} onClear={() => onList(new Set(), null)}
            total={order.length} onAll={() => onList(new Set(order), currentId, true)}/>}
          {selSeg !== null && segEntry && (
            <SectionCard key={selSeg} seg={selSeg} name={aboutSection(selSeg).name} stats={statsFor(published, selSeg, segEntry)} reason={segReason}
              decision={segDecision} reported={segReport} wide={wide} busy={busy} pull={pull}
              onDecide={(change, did) => void onDecide(selSeg, segEntry, change, did)}
              onDismissReport={() => void segChange('studio.act.report_dismiss', () => adminAction(selSeg, 'restore', token))}
              onClose={() => show(null)}/>
          )}
          {wide && !cardOpen && ticked.length === 0 && (
            <p className="pointer-events-auto mx-auto my-0 w-fit rounded-tile bg-surface px-4 py-3 text-callout text-ink shadow-control">{t(tab === 'files' ? 'studio.hint.select' : 'studio.hint.section')}</p>
          )}
        </div>
      </div>
    </div>
  )
}

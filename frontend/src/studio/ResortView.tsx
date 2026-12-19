// One resort: the to-do list on the left, the map on the right with the changes the build has not
// drawn yet.
import {useEffect, useMemo, useRef, useState} from 'react'
import type {Feature, FeatureCollection, LineString, MultiPolygon, Polygon} from 'geojson'
import {format, useLang, type StringKey} from '../i18n'
import {formatDate, loadDescentStats, type DescentStats} from '../map/descents'
import {tileUrl, type Manifest} from '../map/manifest'
import {Button} from '../ui/Button'
import {adminAction, adminTrack} from '../day/client'
import {decide, studioDecisions, studioResort, studioTrack, trackAction, type DecisionRow, type ResortData, type StudioReport, type TrackAction, type TrackRow} from './api'
import {loadPublishedStats, type StudioData, type StudioSegment} from './data'
import type {SegmentStats} from '../map/segments'
import {boundsOf, hiddenDescentsFor, isPending, previewLines, previewRows, todoGroups, type TodoGroups} from './preview'
import {SegmentPanelView, type SegChange} from './SegmentPanel'
import {decisionFor, type SegTodoItem} from './segTodo'
import {decideBody, mapShapes, statsFor} from './segTools'
import StudioMap from './StudioMap'
import {TrackPanelView, type MetaBody} from './TrackPanel'
import {
  actionProblem, cutEdits, draftFor, moveHandle, nearestIndex, splitKept, trimEdits, type Draft, type ReportAction, type TrackButton,
} from './trackTools'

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
    ? format(t('studio.item.day'), {date: (row.added && formatDate(row.added.slice(0, 10), lang.lang)) || row.added || ''})
    : row.label ?? row.id
  // A report reads like its track's row; with no row, a plain "Ski day" / "Recorded run", never the raw id.
  const reportLabel = (r: StudioReport) => {
    if (r.kind === 'segment') return r.target
    const row = tracks?.find(x => x.id === (r.track ?? r.target))
    return row ? trackLabel(row) : t(r.kind === 'descent' ? 'reports.descent' : 'reports.track')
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
  /** a decision changed on the server: the whole list, so the to-do and the map shapes follow */
  onDecisions: (decisions: DecisionRow[]) => void
  /** a track or report changed on the server: reload the counts */
  onChanged: () => void
  onBack: () => void
}

/** The selected track with its stored points, what the panel works on. */
interface Selection { row: TrackRow; pieces: (number | null)[][][]; editable: boolean }

// A track button is the server action of the same name; "add to map" is a check of an unsorted file.
const BUTTON_ACTION = {accept: 'accept', addToMap: 'accept', bin: 'bin', restore: 'restore'} as const satisfies Record<TrackButton, TrackAction>

export default function ResortView({token, manifest, data, decisions, segItems, builtIso, resort, resortNames, reports, onDecisions, onChanged, onBack}: Props) {
  const {t, lang} = useLang()
  const [loaded, setLoaded] = useState<ResortData | 'failed' | null>(null)
  const [stats, setStats] = useState<DescentStats[] | null>(null)
  const [published, setPublished] = useState<Record<string, SegmentStats> | null>(null)
  const [statsFailed, setStatsFailed] = useState(false)
  const [points, setPoints] = useState<Map<string, number[][][]>>(new Map())
  const [selected, setSelected] = useState<string | null>(null)
  const [selSeg, setSelSeg] = useState<string | null>(null)
  const [focus, setFocus] = useState<FeatureCollection | null>(null)
  const [fit, setFit] = useState<[number, number, number, number] | null>(null)
  const [sel, setSel] = useState<Selection | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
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

  const groups = useMemo(() => loaded && loaded !== 'failed' ? todoGroups(loaded, segItems, resort) : null,
    [loaded, segItems, resort])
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

  const show = (key: string, shape: Shape | null, seg: string | null = null) => {
    setSelected(key); setSelSeg(seg); asked.current++
    setSel(null); setDraft(null); setProblem(null)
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
  const showTrack = (key: string, id: string) => {
    setSelected(key); setSelSeg(null); setProblem(null)
    return loadSelection(id, true)
  }
  const onSelect = (item: TodoItem) => {
    const key = itemKey(item)
    if (item.kind === 'track') void showTrack(key, item.row.id)
    else if (item.kind === 'report') {
      const opens = reportOpens(item.report)
      if (opens && 'track' in opens) void showTrack(key, opens.track)
      else if (opens) show(key, data.segments[opens.seg]?.shape ?? null, opens.seg)
      else show(key, null)
    } else {
      const {seg, decision} = item.item
      // A decision the build could not place has no section: its own shape is what to look at.
      show(key, seg !== null ? data.segments[seg]?.shape ?? null : decisions.find(d => d.id === decision)?.shape ?? null, seg)
    }
  }

  // What the panel draws: the kept lines in the focus colour, the parts the draft would take away in red.
  const total = sel ? sel.pieces.reduce((n, p) => n + p.length, 0) : 0
  const trackFocus = useMemo((): FeatureCollection | null => {
    if (!sel || !draft) return null
    let edits = trimEdits(sel.row.edits, draft.start, draft.end, total)
    if (draft.cutTo > draft.cutFrom) edits = cutEdits(edits, draft.cutFrom, draft.cutTo, total)
    const {kept, removed} = splitKept(sel.pieces, edits)
    const line = (coordinates: [number, number][], gone: boolean): Feature<LineString> => ({type: 'Feature',
      properties: gone ? {id: sel.row.id, removed: true} : {id: sel.row.id}, geometry: {type: 'LineString', coordinates}})
    return asCollection([...kept.map(l => line(l, false)), ...removed.map(l => line(l, true))])
  }, [sel, draft, total])

  /** Run a change on the server, then reload the resort, the counts and the selected track. */
  const change = async (id: string, run: () => Promise<{ok: true} | {ok: false; code?: string}>) => {
    setBusy(true); setProblem(null)
    const r = await run()
    if (!r.ok) { setProblem(actionProblem(r.code)); setBusy(false); return }
    for (const key of [...fetched.current.keys()]) if (key.startsWith(`${id}:`)) fetched.current.delete(key)
    const [again] = await Promise.all([studioResort(resort, token), loadSelection(id, false)])
    if (again.ok) setLoaded(again.data)
    onChanged()
    setBusy(false)
  }
  const selId = sel?.row.id ?? null
  const send = (action: TrackAction, extra: Record<string, unknown> = {}) => selId !== null
    ? change(selId, () => trackAction(selId, action, extra, token)) : Promise.resolve()
  const onReport = (r: StudioReport, action: ReportAction) => selId === null ? Promise.resolve() : change(selId, () =>
    r.kind === 'descent' ? adminAction(r.target, action as 'restore' | 'official', token) : adminTrack(r.target, action, token))
  const onPoint = (at: [number, number]) => {
    if (sel?.editable) { const i = nearestIndex(sel.pieces, at); setDraft(d => d && moveHandle(d, i)) }
  }
  const reportsHere = sel && loaded && loaded !== 'failed'
    ? loaded.reports.filter(r => (r.kind === 'track' || r.kind === 'descent') && r.track === sel.row.id) : []

  const shapes = useMemo(() => mapShapes(data, decisions, manifest.version), [data, decisions, manifest.version])

  // A section: its decision and its open report. After a change the decisions (and, for a report, the resort) are read again.
  const segEntry = selSeg !== null ? data.segments[selSeg] ?? null : null
  const segReport = selSeg !== null ? reports.find(r => r.kind === 'segment' && r.target === selSeg) ?? null : null
  const segChange = async (run: () => Promise<{ok: true} | {ok: false; code?: string}>) => {
    setBusy(true); setProblem(null)
    const r = await run()
    if (!r.ok) { setProblem('studio.failed'); setBusy(false); return }
    const list = await studioDecisions(token)
    if (list.ok) onDecisions(list.data.decisions)
    onChanged()
    setBusy(false)
  }
  const onDecide = (seg: string, entry: StudioSegment, change: SegChange) =>
    segChange(() => decide(decideBody(seg, entry, manifest.version, decisionFor(seg, data, decisions, manifest.version), change), token))

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="w-full shrink-0 overflow-auto border-separator md:w-80 md:border-r">
        <div className="flex items-center gap-2 p-3 pb-0">
          <Button variant="plain" small onClick={onBack}>{t('studio.back')}</Button>
          <h1 className="m-0 min-w-0 truncate text-title">{resort ?? t('studio.unknownResort')}</h1>
        </div>
        {loaded === 'failed' && <p role="alert" className="m-3 text-body text-danger">{t('studio.loadFailed')}</p>}
        {groups && <TodoListView groups={groups} tracks={rows ?? undefined} selected={selected} pending={pending} onSelect={onSelect}/>}
        {sel && draft && (
          <TrackPanelView row={sel.row} pieces={sel.pieces} editable={sel.editable} draft={draft} reports={reportsHere}
            resorts={resortNames} busy={busy} problem={problem}
            onAction={b => void send(BUTTON_ACTION[b])} onDraft={setDraft}
            onSaveTrim={() => void send('edits', {edits: trimEdits(sel.row.edits, draft.start, draft.end, total)})}
            onCut={() => void send('edits', {edits: cutEdits(sel.row.edits, draft.cutFrom, draft.cutTo, total)})}
            onClearEdits={() => void send('edits', {edits: null})}
            onMeta={(body: MetaBody) => void send('meta', body)} onReport={(r, a) => void onReport(r, a)}/>
        )}
        {selSeg !== null && segEntry && (
          <SegmentPanelView seg={selSeg} entry={segEntry} stats={statsFor(published, selSeg, segEntry)}
            decision={decisionFor(selSeg, data, decisions, manifest.version)} reported={segReport} busy={busy} problem={problem}
            onDecide={change => void onDecide(selSeg, segEntry, change)}
            onDismissReport={() => void segChange(() => adminAction(selSeg, 'restore', token))}/>
        )}
      </aside>
      <div className="relative min-h-[50vh] flex-1">
        <StudioMap manifest={manifest} lang={lang} hiddenDescents={hiddenDescents} preview={preview} focus={trackFocus ?? focus}
          hiddenShapes={shapes.hidden} editedShapes={shapes.edited} fit={fit}
          onSegment={id => show(`s:${id}`, data.segments[id]?.shape ?? null, id)} onPoint={onPoint}/>
      </div>
    </div>
  )
}

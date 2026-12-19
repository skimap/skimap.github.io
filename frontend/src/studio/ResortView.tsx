// One resort: the to-do list on the left, the map on the right with the changes the build has not
// drawn yet.
import {useEffect, useMemo, useRef, useState} from 'react'
import type {Feature, FeatureCollection, LineString, MultiPolygon, Polygon} from 'geojson'
import {format, useLang, type StringKey} from '../i18n'
import {formatDate, loadDescentStats, type DescentStats} from '../map/descents'
import {tileUrl, type Manifest} from '../map/manifest'
import {Button} from '../ui/Button'
import {studioResort, studioTrack, type DecisionRow, type ResortData, type StudioReport, type TrackRow} from './api'
import type {StudioData} from './data'
import {applyEdits} from './edits'
import {boundsOf, hiddenDescentsFor, isPending, previewLines, previewRows, todoGroups, type TodoGroups} from './preview'
import type {SegTodoItem} from './segTodo'
import StudioMap from './StudioMap'

export type TodoItem =
  | {kind: 'track'; row: TrackRow}
  | {kind: 'report'; report: StudioReport}
  | {kind: 'segment'; item: SegTodoItem}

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
  onSelect: (item: TodoItem) => void
  t?: (key: StringKey) => string
}

export function TodoListView({groups, selected, pending, onSelect, t: tProp}: ListProps) {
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
  return (
    <div className="p-3">
      {pending > 0 && <p className="m-0 rounded-btn bg-accent-soft p-2 text-subhead text-ink">{t('studio.pending')}</p>}
      <Group title="studio.col.new" items={groups.new.map(row => ({item: {kind: 'track', row}, label: trackLabel(row), note: t('studio.item.unchecked')}))}/>
      <Group title="studio.col.reports" items={groups.reports.map(report => ({item: {kind: 'report', report}, label: report.track || report.target || report.kind}))}/>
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
  onBack: () => void
}

export default function ResortView({token, manifest, data, decisions, segItems, builtIso, resort, onBack}: Props) {
  const {t, lang} = useLang()
  const [loaded, setLoaded] = useState<ResortData | 'failed' | null>(null)
  const [stats, setStats] = useState<DescentStats[] | null>(null)
  const [statsFailed, setStatsFailed] = useState(false)
  const [points, setPoints] = useState<Map<string, number[][][]>>(new Map())
  const [selected, setSelected] = useState<string | null>(null)
  const [focus, setFocus] = useState<FeatureCollection | null>(null)
  const [fit, setFit] = useState<[number, number, number, number] | null>(null)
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

  const groups = useMemo(() => loaded && loaded !== 'failed' ? todoGroups(loaded, segItems, resort) : null,
    [loaded, segItems, resort])
  const pending = rows ? rows.filter(r => isPending(r, builtIso)).length : 0

  // The map opens on everything of the resort.
  useEffect(() => {
    if (!rows) return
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

  const show = (key: string, shape: Shape | null) => {
    setSelected(key); asked.current++
    setFocus(shape ? asCollection([shapeFeature(shape)]) : null)
    setFit(shape ? boundsOf([], [shape]) : null)
  }
  const showTrack = async (key: string, id: string) => {
    setSelected(key)
    const mine = ++asked.current
    const r = await studioTrack(id, token)
    if (mine !== asked.current) return
    if (!r.ok) { setFocus(null); return }
    const lines = applyEdits(r.data.pieces as number[][][], r.data.row.edits)
    setFocus(asCollection(lines.map(([, run]): Feature<LineString> => ({type: 'Feature', properties: {id},
      geometry: {type: 'LineString', coordinates: run.map(p => [p[1], p[0]])}}))))
    // An unsorted file with no points draws nothing and keeps the view.
    setFit(boundsOf([r.data.row], []))
  }
  const onSelect = (item: TodoItem) => {
    const key = itemKey(item)
    if (item.kind === 'track') void showTrack(key, item.row.id)
    else if (item.kind === 'report') {
      if (item.report.kind === 'track') void showTrack(key, item.report.track ?? item.report.target)
      else if (item.report.kind === 'segment') show(key, data.segments[item.report.target]?.shape ?? null)
      else show(key, null)
    } else {
      const {seg, decision} = item.item
      // A decision the build could not place has no section: its own shape is what to look at.
      show(key, seg !== null ? data.segments[seg]?.shape ?? null : decisions.find(d => d.id === decision)?.shape ?? null)
    }
  }

  const builtSecs = Date.parse(builtIso) / 1000
  const hiddenShapes = useMemo(() => [
    ...Object.values(data.segments).filter(s => s.hidden && s.resort === resort).map(s => s.shape),
    ...decisions.filter(d => d.active && d.hide && d.resort === resort && d.changed > builtSecs).map(d => d.shape)],
    [data, decisions, resort, builtSecs])
  const editedShapes = useMemo(() =>
    decisions.filter(d => d.active && d.resort === resort && d.changed > builtSecs).map(d => d.shape),
    [decisions, resort, builtSecs])

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="w-full shrink-0 overflow-auto border-separator md:w-80 md:border-r">
        <div className="flex items-center gap-2 p-3 pb-0">
          <Button variant="plain" small onClick={onBack}>{t('studio.back')}</Button>
          <h1 className="m-0 min-w-0 truncate text-title">{resort ?? t('studio.unknownResort')}</h1>
        </div>
        {loaded === 'failed' && <p role="alert" className="m-3 text-body text-danger">{t('studio.loadFailed')}</p>}
        {groups && <TodoListView groups={groups} selected={selected} pending={pending} onSelect={onSelect}/>}
      </aside>
      <div className="relative min-h-[50vh] flex-1">
        <StudioMap manifest={manifest} lang={lang} hiddenDescents={hiddenDescents} preview={preview} focus={focus}
          hiddenShapes={hiddenShapes} editedShapes={editedShapes} fit={fit}
          onSegment={id => show(`s:${id}`, data.segments[id]?.shape ?? null)} onPoint={() => {}}/>
      </div>
    </div>
  )
}

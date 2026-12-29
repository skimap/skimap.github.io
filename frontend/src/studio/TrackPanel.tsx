// The panel of one selected track: check it, add it to the map, bin or restore it, trim its ends, cut out a
// stretch, edit its details and act on the reports about it.
import {Fragment, useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {formatDate} from '../map/descents'
import {reasonCounts} from '../components/ReportsSheet'
import {Button} from '../ui/Button'
import type {Tool} from './ToolRail'
import type {StudioReport, TrackRow} from './api'
import {trackName} from './listModel'
import {byTown, type ResortTowns} from './resortTowns'
import {metaFields, REPORT_TEXT, reportActions, stateText, type Draft, type ReportAction} from './trackTools'

export type MetaBody = {resort?: string | null; skier?: string | null; date?: string | null; /** The resort name is not in the list and is meant so. */ new?: true}

export interface PanelProps {
  row: TrackRow
  /** the stored points, [lat, lon, ele, t] */
  pieces: (number | null)[][][]
  editable: boolean
  draft: Draft
  /** the open reports about this track and its recorded runs */
  reports: StudioReport[]
  /** the resort names the details form suggests */
  resorts: string[]
  /** the towns near them: a town typed as the resort offers the resorts there */
  towns?: ResortTowns
  busy: boolean
  problem: StringKey | null
  /** the rail's tool: Trim and Cut show their sliders, the buttons that apply them are in the options strip */
  tool: Tool
  t?: (key: StringKey) => string
  onDraft: (draft: Draft) => void
  onMeta: (body: MetaBody) => void
  onReport: (report: StudioReport, action: ReportAction) => void
}

const META_TEXT = {resort: 'studio.resort', skier: 'studio.skier', date: 'studio.date'} as const satisfies Record<'resort' | 'skier' | 'date', StringKey>
const MIN_TOWN = 3 // letters typed before towns are looked for
const MAX_NEAR = 5
const FIELD = 'min-h-[44px] w-full rounded-btn border border-separator bg-surface px-2 text-body text-ink'

function MetaForm({row, resorts, towns, busy, t, onMeta}: Pick<PanelProps, 'row' | 'resorts' | 'towns' | 'busy' | 'onMeta'> & {t: (k: StringKey) => string}) {
  const fields = metaFields(row)
  const [values, setValues] = useState<Record<string, string>>(
    () => ({resort: row.resort ?? '', skier: row.skier ?? '', date: row.date ?? ''}))
  // A misspelt name would start a ski area of its own, so a name that is not in the list is asked about first.
  const [asking, setAsking] = useState(false)
  const name = values.resort.trim()
  const unknown = name !== '' && name !== (row.resort ?? '') && !resorts.includes(name)
  const near = unknown && towns && name.length >= MIN_TOWN ? byTown(resorts, towns, name).slice(0, MAX_NEAR) : []
  const submit = (sure: boolean) => {
    if (unknown && !sure) { setAsking(true); return }
    setAsking(false)
    onMeta({...Object.fromEntries(fields.map(f => [f, values[f].trim() === '' ? null : values[f].trim()])), ...(unknown ? {new: true as const} : {})})
  }
  return (
    <form className="mt-4 flex flex-col gap-2" onSubmit={e => { e.preventDefault(); submit(false) }}>
      {fields.map(f => (
        <Fragment key={f}>
          <label className="flex flex-col gap-1 text-subhead text-ink-2">
            {t(META_TEXT[f])}
            <input className={FIELD} type={f === 'date' ? 'date' : 'text'} value={values[f]}
              list={f === 'resort' ? 'studio-resorts' : undefined}
              onChange={e => { setAsking(false); setValues(v => ({...v, [f]: e.target.value})) }}/>
          </label>
          {f === 'resort' && near.length > 0 && (
            <div role="group" aria-label={t('studio.nearTown')} className="flex flex-col gap-1">
              <p className="m-0 text-footnote text-ink-2">{t('studio.nearTown')}</p>
              <div className="flex flex-wrap gap-2">
                {near.map(n => (
                  <Button key={n.resort} variant="secondary" small disabled={busy} onClick={() => { setAsking(false); setValues(v => ({...v, resort: n.resort})) }}>
                    {n.resort} · {n.town}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Fragment>
      ))}
      <datalist id="studio-resorts">{resorts.map(r => <option key={r} value={r}/>)}</datalist>
      {asking ? (
        <div role="alert" className="flex flex-col gap-2">
          <p className="m-0 text-subhead text-ink">{format(t('studio.newResort'), {name})}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" small disabled={busy} onClick={() => submit(true)}>{t('studio.newResortYes')}</Button>
            <Button variant="plain" small onClick={() => setAsking(false)}>{t('studio.cancel')}</Button>
          </div>
        </div>
      ) : <Button type="submit" variant="secondary" small disabled={busy}>{t('studio.saveDetails')}</Button>}
    </form>
  )
}

function Range({label, value, max, onChange}: {label: string; value: number; max: number; onChange: (v: number) => void}) {
  return (
    <label className="flex flex-col gap-1 text-subhead text-ink-2">
      <span>{label} <span className="tabular-nums">{value + 1}</span></span>
      <input type="range" min={0} max={max} value={value} className="min-h-[44px] w-full"
        onChange={e => onChange(Number(e.target.value))}/>
    </label>
  )
}

export function TrackPanelView(p: PanelProps) {
  const lang = useLang()
  const t = p.t ?? lang.t
  const {row, draft, busy} = p
  const n = p.pieces.reduce((s, piece) => s + piece.length, 0)
  const last = Math.max(0, n - 1)
  const set = (patch: Partial<Draft>) => p.onDraft({...draft, ...patch})
  return (
    <section className="border-t border-separator p-3" data-testid="track-panel">
      <h2 className="m-0 break-words text-headline font-semibold text-ink">{row.label ?? trackName(row, t)}</h2>
      <p className="m-0 mt-1 text-subhead text-ink-2">{[formatDate(row.date, lang.lang) ?? t('studio.list.noDate'), t(stateText(row))].join(' · ')}</p>
      {p.problem && <p role="alert" className="m-0 mt-2 text-subhead font-semibold text-danger">{t(p.problem)}</p>}
      {!p.editable ? <p className="m-0 mt-4 text-subhead text-ink-2">{t('studio.notEditable')}</p> : n > 1 && p.tool === 'trim' && (
        <>
          <h3 className="m-0 mt-4 text-body font-semibold text-ink">{t('studio.trim')}</h3>
          <Range label={t('studio.trimStart')} value={draft.start} max={last} onChange={v => set({start: Math.min(v, draft.end)})}/>
          <Range label={t('studio.trimEnd')} value={draft.end} max={last} onChange={v => set({end: Math.max(v, draft.start)})}/>
          <p className="m-0 text-footnote text-ink-2">{format(t('studio.points'), {n: draft.end - draft.start + 1})}</p>
        </>
      )}
      {p.editable && n > 1 && p.tool === 'cut' && (
        <>
          <h3 className="m-0 mt-4 text-body font-semibold text-ink">{t('studio.cut')}</h3>
          <Range label={t('studio.trimStart')} value={draft.cutFrom} max={last} onChange={v => set({cutFrom: Math.min(v, draft.cutTo)})}/>
          <Range label={t('studio.trimEnd')} value={draft.cutTo} max={last} onChange={v => set({cutTo: Math.max(v, draft.cutFrom)})}/>
          <p className="m-0 text-footnote text-ink-2">{format(t('studio.points'), {n: draft.cutTo - draft.cutFrom + 1})}</p>
        </>
      )}

      <MetaForm key={row.id} row={row} resorts={p.resorts} towns={p.towns} busy={busy} t={t} onMeta={p.onMeta}/>

      {p.reports.map(r => (
        <div key={`${r.kind}:${r.target}`} className="mt-4" data-testid="track-report">
          <p className="m-0 text-subhead text-ink-2">{reasonCounts(r.reasons, t)}</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {reportActions(r).map(a => (
              <Button key={a} variant="secondary" small disabled={busy} onClick={() => p.onReport(r, a)}>{t(REPORT_TEXT[a])}</Button>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}


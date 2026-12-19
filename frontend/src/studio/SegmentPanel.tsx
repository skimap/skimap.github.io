// The panel of one selected slope section: its numbers, whether it was checked, hidden or changed by
// hand, the buttons to check or hide it, the form for the marked run and grade, and its reports.
import {useState} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {reasonCounts} from '../components/ReportsSheet'
import {GRADE_COLORS, percentText, type SegmentStats} from '../map/segments'
import {Button} from '../ui/Button'
import type {DecideBody, DecisionRow, StudioReport} from './api'
import type {StudioSegment} from './data'
import {clearChange, formChange, LEVEL_TEXT, segState, STATE_TEXT} from './segTools'

export type SegChange = Partial<Pick<DecideBody, 'accept' | 'hide' | 'run' | 'signed' | 'grade'>>

export interface SegmentPanelProps {
  seg: string
  entry: StudioSegment
  stats: SegmentStats | null
  decision: DecisionRow | null
  /** the open report about this section */
  reported: StudioReport | null
  busy: boolean
  problem: StringKey | null
  t?: (key: StringKey) => string
  onDecide: (change: SegChange) => void
  onDismissReport: () => void
}

const FIELD = 'min-h-[44px] w-full rounded-btn border border-separator bg-surface px-2 text-body text-ink'
const LEVELS = [0, 1, 2] as const

function Dot({level}: {level: 0 | 1 | 2}) {
  return <span aria-hidden="true" className="mr-1 inline-block h-3 w-3 rounded-full align-middle" style={{background: GRADE_COLORS[level]}}/>
}

function EditForm({decision, stats, busy, t, onSave}: {
  decision: DecisionRow | null; stats: SegmentStats | null; busy: boolean; t: (k: StringKey) => string
  onSave: (change: SegChange) => void
}) {
  const [run, setRun] = useState(decision?.run ?? '')
  const [colour, setColour] = useState(decision?.signed == null ? '' : String(decision.signed))
  const [grade, setGrade] = useState(decision?.grade == null ? '' : String(decision.grade))
  return (
    <form className="mt-4 flex flex-col gap-2" onSubmit={e => { e.preventDefault(); onSave(formChange(run, colour, grade)) }}>
      <label className="flex flex-col gap-1 text-subhead text-ink-2">
        {t('studio.seg.runName')}
        <input className={FIELD} type="text" maxLength={80} value={run} placeholder={stats?.run ?? ''} onChange={e => setRun(e.target.value)}/>
      </label>
      <label className="flex flex-col gap-1 text-subhead text-ink-2">
        {t('studio.seg.runColour')}
        <select className={FIELD} value={run.trim() === '' ? '' : colour} disabled={run.trim() === ''} onChange={e => setColour(e.target.value)}>
          <option value="">{t('studio.seg.noColour')}</option>
          {LEVELS.map(l => <option key={l} value={String(l)}>{t(LEVEL_TEXT[l])}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-subhead text-ink-2">
        {t('studio.seg.grade')}
        <select className={FIELD} value={grade} onChange={e => setGrade(e.target.value)}>
          <option value="">{t('studio.seg.asMeasured')}</option>
          {LEVELS.map(l => <option key={l} value={String(l)}>{t(LEVEL_TEXT[l])}</option>)}
        </select>
      </label>
      <Button type="submit" variant="secondary" small disabled={busy}>{t('studio.seg.save')}</Button>
    </form>
  )
}

export function SegmentPanelView(p: SegmentPanelProps) {
  const lang = useLang()
  const t = p.t ?? lang.t
  const {stats, decision, busy} = p
  const state = segState(decision)
  const hidden = state === 'hidden'
  return (
    <section className="border-t border-separator p-3" data-testid="segment-panel">
      <h2 className="m-0 break-words text-headline font-semibold text-ink">{t('seg.title')}</h2>
      {STATE_TEXT[state] && <p className="m-0 mt-1 text-subhead text-ink-2">{t(STATE_TEXT[state])}</p>}
      {p.problem && <p role="alert" className="m-0 mt-2 text-subhead font-semibold text-danger">{t(p.problem)}</p>}

      {stats && (
        <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-subhead text-ink">
          <dt className="text-ink-2">{t('seg.avg')}</dt><dd className="m-0 tabular-nums">{percentText(stats.avg, stats.rough)}</dd>
          <dt className="text-ink-2">{t('seg.max')}</dt><dd className="m-0 tabular-nums">{percentText(stats.max, stats.rough)}</dd>
          <dt className="text-ink-2">{t('studio.seg.runName')}</dt>
          <dd className="m-0">{stats.run ? <>{stats.signed !== null && <Dot level={stats.signed}/>}{stats.run}</> : t('studio.seg.none')}</dd>
          <dt className="text-ink-2">{t('seg.measured')}</dt>
          <dd className="m-0">{stats.measured === null ? '–' : <><Dot level={stats.measured}/>{t(LEVEL_TEXT[stats.measured])}</>}</dd>
        </dl>
      )}
      {stats && <p className="m-0 mt-1 text-footnote text-ink-2">{stats.passes === 1 ? t('seg.passesOne') : format(t('seg.passes'), {n: stats.passes})}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" small disabled={busy} onClick={() => p.onDecide({accept: true})}>{t('studio.seg.accept')}</Button>
        <Button variant="secondary" small disabled={busy} onClick={() => p.onDecide({hide: !hidden})}>
          {t(hidden ? 'studio.seg.unhide' : 'studio.seg.hide')}
        </Button>
        {decision && <Button variant="plain" small disabled={busy} onClick={() => p.onDecide(clearChange)}>{t('studio.seg.clear')}</Button>}
      </div>

      <EditForm key={`${p.seg}:${decision?.id ?? ''}:${decision?.changed ?? ''}`} decision={decision} stats={stats} busy={busy} t={t}
        onSave={p.onDecide}/>

      {p.reported && (
        <div className="mt-4" data-testid="segment-report">
          <p className="m-0 text-subhead text-ink-2">{reasonCounts(p.reported.reasons, t)}</p>
          <Button variant="secondary" small className="mt-1" disabled={busy} onClick={p.onDismissReport}>{t('reports.dismiss')}</Button>
        </div>
      )}
    </section>
  )
}

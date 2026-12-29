// The card at the bottom of the map for the open slope section: its numbers, each of which says what it means when it is
// pointed at or tapped, why the section waits, and what can be decided about it. SectionList is the list of the waiting ones.
import {useState, type ReactNode} from 'react'
import {reasonCounts} from '../components/ReportsSheet'
import {format, useLang, type StringKey} from '../i18n'
import {GRADE_COLORS, percentText, type SegmentStats} from '../map/segments'
import {CheckIcon, CloseIcon, HideIcon, InfoIcon, PenIcon, ShowIcon} from '../ui/icons'
import {fieldClass} from '../ui/field'
import {radioKeys, radioTab} from '../ui/radioKeys'
import type {DecideBody, DecisionRow, Level, StudioReport} from './api'
import {DockButton, HeadButton, PullCard, TINT, type Pull} from './dock'
import type {SegTodoItem} from './segTodo'
import {clearChange, formChange, LEVEL_TEXT, REASON_TEXT, segState, STATE_TEXT} from './segTools'
import {KEY_CHIP} from './shortcuts'

export type SegChange = Partial<Pick<DecideBody, 'accept' | 'hide' | 'run' | 'signed' | 'grade'>>
/** What a decision was, for the notice and for whether the next section opens. */
export type SegDid = 'accept' | 'hide' | 'show' | 'save' | 'clear'

export interface SectionCardProps {
  seg: string
  name: string
  stats: SegmentStats | null
  /** why it waits for review; null when it does not */
  reason: SegTodoItem['reason'] | null
  decision: DecisionRow | null
  /** the open report about this section */
  reported: StudioReport | null
  wide: boolean
  busy: boolean
  pull: Pull
  onDecide: (change: SegChange, did: SegDid) => void
  onDismissReport: () => void
  onClose: () => void
}

const LEVELS = [0, 1, 2] as const
const Dot = ({level, size = 12}: {level: Level | null; size?: number}) => (
  <span aria-hidden="true" className={`inline-block shrink-0 rounded-full border border-field-border ${level === null ? 'border-dashed' : ''}`} style={{width: size, height: size, background: level === null ? 'transparent' : GRADE_COLORS[level]}}/>
)

type Tip = 'avg' | 'max' | 'run' | 'measured'
const TIP_TEXT = {avg: 'studio.sec.tip.avg', max: 'studio.sec.tip.max', run: 'studio.sec.tip.run', measured: 'studio.sec.tip.measured'} as const satisfies Record<Tip, StringKey>
const WHY_TEXT = {reported: 'studio.sec.tip.reported', drift: 'studio.sec.tip.drift', low: 'studio.sec.tip.low'} as const satisfies Record<SegTodoItem['reason'], StringKey>

export function SectionCard(p: SectionCardProps) {
  const {t} = useLang()
  const {stats, decision, busy, wide} = p
  const [editing, setEditing] = useState(false)
  /** the number tapped last, and the one under the mouse, which goes first */
  const [tapped, setTapped] = useState<Tip | null>(null)
  const [over, setOver] = useState<Tip | null>(null)
  const tip = over ?? tapped
  const state = segState(decision)
  const hidden = state === 'hidden'
  const HideShow = hidden ? ShowIcon : HideIcon
  const about = [p.reason ? t(REASON_TEXT[p.reason]) : null, STATE_TEXT[state] ? t(STATE_TEXT[state]) : null,
    stats && (stats.passes === 1 ? t('seg.passesOne') : format(t('seg.passes'), {n: stats.passes}))].filter(Boolean).join(' · ')

  const stat = (id: Tip, label: StringKey, value: ReactNode) => (
    <button key={id} type="button" aria-pressed={tip === id} onClick={() => setTapped(x => x === id ? null : id)}
      onPointerEnter={e => { if (e.pointerType === 'mouse') setOver(id) }} onPointerLeave={() => setOver(null)}
      className={`min-h-[56px] min-w-0 flex-1 basis-[40%] cursor-help rounded-btn border-0 px-2 py-1 text-left md:basis-[150px] ${tip === id ? 'bg-accent-tint' : 'bg-transparent'} focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text`}>
      <span className="flex items-center gap-1 text-footnote text-ink-2"><span>{t(label)}</span><InfoIcon size={15}/></span>
      <span className="flex items-center gap-1.5 text-headline font-semibold tabular-nums text-ink">{value}</span>
    </button>
  )
  const approve = (
    <DockButton kind="main" className={wide ? '' : 'w-full'} icon={<CheckIcon size={20}/>} text={t('studio.do.approve')} chip={KEY_CHIP.approve} disabled={busy}
      onClick={() => p.onDecide({accept: true}, 'accept')}/>
  )
  const rest = (
    <>
      <DockButton className="flex-1 md:flex-none" icon={<HideShow size={20}/>} text={t(hidden ? 'studio.card.show' : 'studio.do.hide')} chip={KEY_CHIP.hide} disabled={busy}
        onClick={() => p.onDecide({hide: !hidden}, hidden ? 'show' : 'hide')}/>
      <DockButton className="flex-1 md:flex-none" icon={<PenIcon size={20}/>} text={t('studio.sec.edit')} expanded={editing} onClick={() => setEditing(e => !e)}/>
    </>
  )
  return (
    <PullCard label={p.name} wide={wide} pull={p.pull} foot={wide ? <div className="flex flex-wrap gap-2">{approve}{rest}</div> : approve} head={
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-headline font-bold [overflow-wrap:anywhere] md:text-[length:calc(var(--ts)*20px)] md:leading-[calc(var(--ts)*26px)]">{p.name}</h2>
          <p className="m-0 text-subhead text-ink-2">{about}</p>
        </div>
        <span className="-mr-2.5"><HeadButton label={t('studio.card.close')} quiet onClick={p.onClose}><CloseIcon/></HeadButton></span>
      </div>
    }>

      {p.reported && (
        <div data-testid="segment-report" className={`flex flex-wrap items-center gap-2 rounded-btn py-1 pl-3 pr-1 ${TINT.danger}`}>
          <p className="m-0 min-w-0 flex-1 basis-[150px] text-subhead font-semibold">{format(t('studio.card.report'), {reasons: reasonCounts(p.reported.reasons, t)})}</p>
          <button type="button" disabled={busy} onClick={p.onDismissReport}
            className="min-h-[44px] rounded-btn border-0 bg-surface px-3 text-subhead font-semibold text-ink active:opacity-70 disabled:opacity-40 md:min-h-[36px]">{t('reports.dismiss')}</button>
        </div>
      )}

      {editing ? <EditForm key={`${decision?.id ?? ''}:${decision?.changed ?? ''}`} decision={decision} stats={stats} busy={busy} onDecide={p.onDecide}/> : (
        <>
          {stats && (
            <div className="-mx-2 flex flex-wrap gap-1">
              {stat('avg', 'seg.avg', percentText(stats.avg, stats.rough))}
              {stat('max', 'seg.max', percentText(stats.max, stats.rough))}
              {stat('run', 'studio.seg.runName', stats.run ? <><Dot level={stats.signed}/><span className="truncate">{stats.run}</span></> : '–')}
              {stat('measured', 'studio.sec.measured', stats.measured === null ? '–' : <><Dot level={stats.measured}/>{t(LEVEL_TEXT[stats.measured])}</>)}
            </div>
          )}
          {/* Two lines are kept free, so that the card does not jump while the numbers are read. */}
          <p className="m-0 min-h-[calc(var(--ts)*40px)] text-subhead text-ink-2 md:min-h-[calc(var(--ts)*20px)]">{t(tip ? TIP_TEXT[tip] : p.reason ? WHY_TEXT[p.reason] : 'studio.sec.tip.none')}</p>
        </>
      )}

      {/* On a phone Approve is the foot, where the thumb is. */}
      {!wide && <div className="flex flex-wrap gap-2">{rest}</div>}
    </PullCard>
  )
}

/** The run's name, the colour on its sign, and a steepness grade in place of the measured one. */
function EditForm({decision, stats, busy, onDecide}: Pick<SectionCardProps, 'decision' | 'stats' | 'busy' | 'onDecide'>) {
  const {t} = useLang()
  const [run, setRun] = useState(decision?.run ?? '')
  const [colour, setColour] = useState(decision?.signed == null ? '' : String(decision.signed))
  const [grade, setGrade] = useState(decision?.grade == null ? '' : String(decision.grade))
  const unnamed = run.trim() === ''
  const shown = unnamed ? '' : colour
  const choices = ['', ...LEVELS.map(String)]
  return (
    <form className="flex flex-col gap-3" onSubmit={e => { e.preventDefault(); onDecide(formChange(run, colour, grade), 'save') }}>
      <div className="flex flex-wrap gap-3">
        <label className="flex min-w-0 flex-1 basis-[200px] flex-col gap-1 text-footnote text-ink-2">
          {t('studio.seg.runName')}
          <input className={fieldClass} type="text" maxLength={80} value={run} placeholder={stats?.run ?? ''} onChange={e => setRun(e.target.value)}/>
        </label>
        <div className="flex flex-col gap-1 text-footnote text-ink-2">
          <span id="sec-colour">{t('studio.seg.runColour')}</span>
          <div role="radiogroup" aria-labelledby="sec-colour" onKeyDown={radioKeys} className="flex">
            {choices.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={shown === c} tabIndex={radioTab(shown === c, i === 0, true)} disabled={unnamed} onClick={() => setColour(c)}
                aria-label={c === '' ? t('studio.seg.noColour') : t(LEVEL_TEXT[Number(c) as Level])} title={c === '' ? t('studio.seg.noColour') : t(LEVEL_TEXT[Number(c) as Level])}
                className="grid h-11 w-11 place-items-center rounded-full border-0 bg-transparent p-0 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text">
                <span className={`grid place-items-center rounded-full p-[3px] ${shown === c && !unnamed ? 'shadow-[0_0_0_2px_var(--accent-text)]' : ''}`}><Dot level={c === '' ? null : Number(c) as Level} size={28}/></span>
              </button>
            ))}
          </div>
        </div>
        <label className="flex min-w-0 flex-1 basis-[170px] flex-col gap-1 text-footnote text-ink-2">
          {t('studio.seg.grade')}
          <select className={fieldClass} value={grade} onChange={e => setGrade(e.target.value)}>
            <option value="">{t('studio.seg.asMeasured')}</option>
            {LEVELS.map(l => <option key={l} value={String(l)}>{t(LEVEL_TEXT[l])}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="min-h-[44px] rounded-btn border-0 bg-accent px-4 text-callout font-semibold text-on-accent active:opacity-70 disabled:opacity-40">{t('studio.saveDetails')}</button>
        {decision && <DockButton kind="plain" text={t('studio.seg.clear')} disabled={busy} onClick={() => onDecide(clearChange, 'clear')}/>}
      </div>
    </form>
  )
}

interface ListProps {
  items: SegTodoItem[]
  /** the open section */
  current: string | null
  about: (seg: string | null) => {name: string; signed: Level | null; max: string}
  onOpen: (item: SegTodoItem) => void
}

/** The slope sections waiting for review, in the list's place when its tab is open. */
export function SectionList({items, current, about, onOpen}: ListProps) {
  const {t} = useLang()
  if (items.length === 0) return <p className="m-0 p-4 text-subhead text-ink-2">{t('studio.sections.empty')}</p>
  return (
    <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0">
      {items.map(item => {
        const a = about(item.seg), on = item.seg !== null && item.seg === current
        return (
          <li key={item.seg ?? `decision:${item.decision}`} className="border-t border-separator">
            <button type="button" onClick={() => onOpen(item)} aria-current={on ? 'true' : undefined}
              className={`flex min-h-[60px] w-full items-center gap-3 border-0 px-4 py-2 text-left ${on ? 'bg-accent-tint' : 'bg-transparent active:bg-surface-2'}`}>
              <Dot level={a.signed} size={14}/>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-callout font-semibold text-ink">{a.name}</span>
                <span className="block text-subhead text-ink-2">{t(REASON_TEXT[item.reason])}</span>
              </span>
              <span className="shrink-0 text-subhead tabular-nums text-ink-2">{a.max}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// The card at the bottom of the map for the open file: what it is, its timeline, and everything that can be done to it.
// On a phone Approve and Bin are at hand and the rest is under More. SeveralCard is the same for the ticked files.
import {useEffect, useState} from 'react'
import {reasonCounts} from '../components/ReportsSheet'
import {format, useLang, type StringKey} from '../i18n'
import {formatDate} from '../map/descents'
import {BackIcon, BinIcon, CheckIcon, ChevronIcon, CloseIcon, HideIcon, MoreIcon, PenIcon, RemovedIcon, ShowIcon, WarnIcon} from '../ui/icons'
import {decimal} from '../ui/num'
import type {Removed, StudioReport} from './api'
import {DetailsForm, type MetaBody} from './DetailsForm'
import {Badge, Card, DockButton, DockSwitch, HeadButton, MoreRow, OfficialSwitch, PullCard, TINT, type Pull} from './dock'
import {applies, type BarAction} from './fileActions'
import {shortDate, timeOf, trackName, type Row} from './listModel'
import {partSize, removedText, WHY_TEXT} from './removedParts'
import type {ResortTowns} from './resortTowns'
import {KEY_CHIP} from './shortcuts'
import {Timeline} from './Timeline'
import {scrubLabel, type TrackPoint} from './timelineModel'
import {REPORT_TEXT, reportActions, type Draft, type ReportAction} from './trackTools'

export type CardAction = BarAction | 'show'
type Jump = {from: number; to: number}

export interface FileCardProps {
  row: Row
  /** where the file is in the list; null when the list does not show it */
  place: {n: number; of: number} | null
  wide: boolean
  busy: boolean
  pull: Pull
  /** the open reports about this file and its recorded runs */
  reports: StudioReport[]
  resorts: string[]
  towns?: ResortTowns
  /** every point, the stored pieces one after the other; null until they are here */
  points: TrackPoint[] | null
  jumpList: Jump[]
  draft: Draft
  editable: boolean
  scrub: number | null
  /** the first point of the jump N went to */
  jump: number | null
  /** what the cleaning took off this ski day: whether it is shown, what it is (null until it is here) and the chosen part */
  showRemoved: boolean
  removed: Removed | null
  part: number | null
  onShowRemoved: (on: boolean) => void
  onPart: (i: number | null) => void
  onPutBack: () => void
  onAction: (a: CardAction) => void
  onReport: (report: StudioReport, action: ReportAction) => void
  onMeta: (body: MetaBody) => void
  onDraft: (d: Draft) => void
  onEnd: (d: Draft) => void
  onScrub: (i: number | null) => void
  onCut: () => void
  onDropCut: () => void
  onCutJump: (j: Jump) => void
  onReset: () => void
  onPrev: () => void
  onNext: () => void
  onClose: () => void
}

const WARN_TEXT = {fast: 'studio.card.warn.fast', outside: 'studio.card.warn.outside', cleaned: 'studio.card.warn.cleaned'} as const satisfies Record<string, StringKey>
const NO_POINTS: TrackPoint[] = []

export function FileCard(p: FileCardProps) {
  const {t, lang} = useLang()
  const {row, wide, busy, place, draft, pull} = p
  const [open, setOpen] = useState<'more' | 'details' | null>(null)
  const toggle = (what: 'more' | 'details') => setOpen(o => o === what ? null : what)
  const name = trackName(row, t)
  const all = (row.recorded ?? 0) / 1000
  const km = typeof row.km !== 'number' ? '' : all > row.km ? format(t(wide ? 'studio.card.kmOf' : 'studio.card.kmOfShort'), {km: decimal(row.km, 1, lang), all: decimal(all, 1, lang)}) : `${decimal(row.km, 1, lang)} km`
  const part = p.showRemoved && p.part !== null ? p.removed?.removed[p.part] ?? null : null
  const when = [wide ? formatDate(row.date, lang) : shortDate(row.date, lang), timeOf(row), km].filter(Boolean).join(' · ') || t('studio.list.noDate')
  const warns = (['fast', 'outside', 'cleaned'] as const).filter(w => row.warnings?.includes(w)).map(w => t(WARN_TEXT[w])).join(', ')
  const marked = draft.cutTo > draft.cutFrom
  const small = !wide && pull.size === 'small'
  // A part marked to be cut has its buttons beside the timeline, a removed part has its own.
  const needsRoom = marked || part !== null
  useEffect(() => { if (needsRoom && small) pull.onSize('medium') }, [needsRoom]) // eslint-disable-line react-hooks/exhaustive-deps
  const onMore = () => { if (small) { setOpen('more'); pull.onSize('medium') } else toggle('more') }
  const jump = p.jumpList.find(j => j.from === p.jump) ?? p.jumpList[0]
  const edited = !!row.edits && (row.edits.keep !== null || row.edits.cuts.length > 0)
  const hidden = applies('hide', row) ? null : 'show'
  const approve = applies('approve', row)
  const laneText = p.points === null ? t('studio.card.loading') : !p.editable ? t('studio.notEditable')
    : p.scrub !== null && p.points.length > 0 ? scrubLabel(p.points, p.scrub)
      : p.showRemoved && row.source === 'day' ? removedText(p.removed, t)
      : p.jumpList.length === 1 ? t('studio.card.jumpsOne') : p.jumpList.length > 1 ? format(t('studio.card.jumps'), {n: p.jumpList.length})
        : t(wide ? 'studio.card.hint' : 'studio.card.hintShort')
  const removedSwitch = row.source === 'day' && (
    <DockSwitch on={p.showRemoved} text={t('studio.removed.show')} icon={<RemovedIcon/>} wide={wide} small onChange={p.onShowRemoved}/>
  )
  const hideText = t(hidden ? 'studio.card.show' : 'studio.do.hide')
  const HideShow = hidden ? ShowIcon : HideIcon
  const onHide = () => p.onAction(hidden ?? 'hide')

  const head = (
    <>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h2 className="m-0 min-w-0 text-headline font-bold [overflow-wrap:anywhere] md:text-[length:calc(var(--ts)*20px)] md:leading-[calc(var(--ts)*26px)]">{name}</h2>
            {row.hidden ? <Badge text={t('studio.card.hidden')} tint="plain"/> : row.state === 'unsorted' ? <Badge text={t('studio.card.offMap')} tint="plain"/>
              : !row.official && row.checked && <Badge text={t('studio.card.approved')} tint="ok"/>}
            {row.official && <Badge text={t('studio.do.official')} tint="warn"/>}
          </div>
          <p className="m-0 text-subhead text-ink-2">{when}{warns && <span className="block font-semibold text-danger md:inline">{wide && ' · '}{warns}</span>}</p>
        </div>
        <div className="-mr-2.5 flex shrink-0 items-center self-start md:self-center">
          <HeadButton label={t('studio.do.prev')} disabled={busy || (place !== null && place.n <= 1)} onClick={p.onPrev}><BackIcon/></HeadButton>
          {place && <span className="min-w-[40px] whitespace-nowrap text-center text-subhead tabular-nums text-ink-2">{place.n} / {place.of}</span>}
          <HeadButton label={t('studio.do.next')} disabled={busy || (place !== null && place.n >= place.of)} onClick={p.onNext}><ChevronIcon/></HeadButton>
          <HeadButton label={t('studio.card.close')} quiet onClick={p.onClose}><CloseIcon/></HeadButton>
        </div>
      </div>

      {p.reports.map(r => (
        <div key={`${r.kind}:${r.target}`} data-testid="track-report" className={`flex flex-wrap items-center gap-2 rounded-btn py-1 pl-3 pr-1 ${TINT.danger}`}>
          <span className="shrink-0 text-danger"><WarnIcon size={20}/></span>
          <p className="m-0 min-w-0 flex-1 basis-[150px] text-subhead font-semibold">{format(t('studio.card.report'), {reasons: reasonCounts(r.reasons, t)})}</p>
          {/* Hiding and approving the file are the card's own buttons; a reported run has none. */}
          {reportActions(r).filter(a => r.kind !== 'track' || (a !== 'hide' && a !== 'accept')).map(a => (
            <button key={a} type="button" disabled={busy} onClick={() => p.onReport(r, a)}
              className="min-h-[44px] rounded-btn border-0 bg-surface px-3 text-subhead font-semibold text-ink active:opacity-70 disabled:opacity-40 md:min-h-[36px]">{t(REPORT_TEXT[a])}</button>
          ))}
        </div>
      ))}
    </>
  )
  const foot = wide ? (
    <div className="flex flex-wrap gap-2">
      {approve && <DockButton kind="main" icon={<CheckIcon size={20}/>} text={t('studio.do.approve')} chip={KEY_CHIP.approve} disabled={busy} onClick={() => p.onAction('approve')}/>}
      <DockButton kind="bad" icon={<BinIcon size={20}/>} text={t('studio.do.bin')} chip={KEY_CHIP.bin} disabled={busy} onClick={() => p.onAction('bin')}/>
      <DockButton icon={<HideShow size={20}/>} text={hideText} chip={KEY_CHIP.hide} disabled={busy} onClick={onHide}/>
      <DockButton icon={<PenIcon size={20}/>} text={t('studio.card.details')} expanded={open === 'details'} onClick={() => toggle('details')}/>
      <span className="flex-1"/>
      <OfficialSwitch rows={[row]} wide disabled={busy} onAction={p.onAction}/>
    </div>
  ) : <PhoneRow more={open === 'more' && !small} busy={busy} approve={approve} onMore={onMore} onAction={p.onAction}/>

  return (
    <PullCard label={name} wide={wide} pull={pull} head={head} foot={foot}>
      {part ? (
        <div data-testid="removed-part" className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-[200px]">
            <p className="m-0 text-callout font-semibold">{t(WHY_TEXT[part.why])}</p>
            <p className="m-0 text-subhead tabular-nums text-ink-2">{partSize(part, lang, t)}</p>
          </div>
          <div className="flex gap-1">
            <DockButton kind="plain" small text={t('studio.cancel')} onClick={() => p.onPart(null)}/>
            <DockButton small text={t('studio.removed.putBack')} disabled={busy} onClick={p.onPutBack}/>
          </div>
        </div>
      ) : open === 'details'
        ? <DetailsForm key={row.resort} row={row} resorts={p.resorts} towns={p.towns} busy={busy} onMeta={p.onMeta} onCancel={() => setOpen(null)}/>
        : (
          <div className="flex flex-col gap-1.5">
            <div className="flex min-h-[44px] items-center justify-between gap-2.5 md:min-h-[36px]">
              <p className="m-0 min-w-0 flex-1 text-subhead tabular-nums text-ink-2">{laneText}</p>
              {p.editable && (marked ? (
                <div className="flex gap-1">
                  <DockButton kind="plain" small text={t('studio.cancel')} onClick={p.onDropCut}/>
                  <DockButton kind="cut" small text={t('studio.cutApply')} disabled={busy} onClick={p.onCut}/>
                </div>
              ) : (
                <>
                  {jump && <DockButton kind="cut" small text={t('studio.timeline.cutJump')} disabled={busy} onClick={() => p.onCutJump(jump)}/>}
                  {edited && (wide || !jump) && <DockButton kind="plain" small className="-mr-3" text={t('studio.clearEdits')} disabled={busy} onClick={p.onReset}/>}
                </>
              ))}
              {wide && !marked && removedSwitch}
            </div>
            <Timeline points={p.points ?? NO_POINTS} jumpList={p.jumpList} cuts={row.edits?.cuts} draft={draft} editable={p.editable} busy={busy}
              scrub={p.scrub} onDraft={p.onDraft} onEnd={p.onEnd} onScrub={p.onScrub}/>
          </div>
        )}

      {!wide && open === 'more' && (
        <div className="flex flex-col gap-0.5 border-t border-separator pt-1.5">
          {removedSwitch}
          <OfficialSwitch rows={[row]} wide={false} disabled={busy} onAction={p.onAction}/>
          <MoreRow icon={<HideShow/>} text={hideText} disabled={busy} onClick={onHide}/>
          <MoreRow icon={<PenIcon/>} text={t('studio.card.details')} onClick={() => setOpen('details')}/>
        </div>
      )}
    </PullCard>
  )
}

/** The bottom row on a phone: More, Bin and the wide Approve. */
function PhoneRow({more, busy, approve, onMore, onAction}: {more: boolean; busy: boolean; approve: boolean | 'off'; onMore: () => void; onAction: (a: 'bin' | 'approve') => void}) {
  const {t} = useLang()
  return (
    <div className="flex gap-2">
      <DockButton icon={<MoreIcon/>} label={t('studio.card.more')} expanded={more} onClick={onMore}/>
      <DockButton kind="bad" className="flex-1" icon={<BinIcon size={20}/>} text={t('studio.do.bin')} disabled={busy} onClick={() => onAction('bin')}/>
      {approve && <DockButton kind="main" className="flex-[1.7]" icon={<CheckIcon size={20}/>} text={t('studio.do.approve')} disabled={busy || approve === 'off'} onClick={() => onAction('approve')}/>}
    </div>
  )
}

interface SeveralProps {
  /** the ticked files */
  rows: Row[]
  wide: boolean
  busy: boolean
  /** how many files the list shows, and ticking them all */
  total: number
  onAll: () => void
  onAction: (a: BarAction) => void
  onClear: () => void
}

export function SeveralCard({rows, wide, busy, total, onAll, onAction, onClear}: SeveralProps) {
  const {t} = useLang()
  const [more, setMore] = useState(false)
  const can = (a: BarAction) => rows.some(r => applies(a, r))
  const title = format(t('studio.list.selected'), {n: rows.length})
  return (
    <Card label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 aria-live="polite" className="m-0 min-w-0 flex-1 text-headline font-bold tabular-nums">{title}</h2>
        {rows.length < total && <DockButton kind="plain" small text={format(t('studio.list.pickAll'), {n: total})} onClick={onAll}/>}
        {wide ? <DockButton kind="plain" small className="-mr-3" text={t('studio.list.clear')} onClick={onClear}/>
          : <span className="-mr-2.5"><HeadButton quiet label={t('studio.list.clear')} onClick={onClear}><CloseIcon size={22}/></HeadButton></span>}
      </div>
      {wide ? (
        <div className="flex flex-wrap gap-2">
          <DockButton kind="main" icon={<CheckIcon size={20}/>} text={t('studio.do.approve')} chip={KEY_CHIP.approve} disabled={busy || !can('approve')} onClick={() => onAction('approve')}/>
          <DockButton kind="bad" icon={<BinIcon size={20}/>} text={t('studio.do.bin')} chip={KEY_CHIP.bin} disabled={busy} onClick={() => onAction('bin')}/>
          <DockButton icon={<HideIcon size={20}/>} text={t('studio.do.hide')} chip={KEY_CHIP.hide} disabled={busy || !can('hide')} onClick={() => onAction('hide')}/>
          <OfficialSwitch rows={rows} wide disabled={busy} onAction={onAction}/>
        </div>
      ) : (
        <>
          {more && (
            <div className="flex flex-col gap-0.5 border-t border-separator pt-1.5">
              <OfficialSwitch rows={rows} wide={false} disabled={busy} onAction={onAction}/>
              <MoreRow icon={<HideIcon/>} text={t('studio.do.hide')} disabled={busy || !can('hide')} onClick={() => onAction('hide')}/>
            </div>
          )}
          <PhoneRow more={more} busy={busy} approve={can('approve') || 'off'} onMore={() => setMore(m => !m)} onAction={onAction}/>
        </>
      )}
    </Card>
  )
}

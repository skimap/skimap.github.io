// The pieces the cards at the bottom of the studio's map are made of: the card itself, its buttons, the Official
// switch and the notice above it. On a phone the card is a sheet across the bottom, on a laptop it floats.
import type {ReactNode} from 'react'
import {useLang} from '../i18n'
import {CloseIcon, StarIcon} from '../ui/icons'
import {markOf} from './fileActions'
import type {Row} from './listModel'
import {PullSheet, type SheetSize} from './PullSheet'

const RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text'
export const TINT = {
  danger: 'bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]', ok: 'bg-[color-mix(in_srgb,var(--ok)_14%,transparent)] text-ok',
  warn: 'bg-[color-mix(in_srgb,var(--warn)_16%,transparent)] text-warn', plain: 'bg-surface-2 text-ink-2',
}

export function Card({children, label}: {children: ReactNode; label: string}) {
  return (
    <section aria-label={label} className="pointer-events-auto flex max-h-[calc(100dvh-72px)] w-full flex-col gap-2.5 overflow-y-auto rounded-t-sheet bg-surface px-4 pb-4 pt-3 text-ink shadow-sheet md:gap-3 md:rounded-sheet md:px-[18px] md:pb-[18px] md:pt-3.5 md:shadow-[0_6px_24px_var(--scrim-shadow)]">
      {children}
    </section>
  )
}

/** How a card is pulled on a phone: its size is kept by the page, so that the next file's card has it too. */
export interface Pull { size: SheetSize; onSize: (s: SheetSize) => void; onRest?: (height: number, size: SheetSize) => void }

/** A card that on a phone pulls down to its head and foot, to free the map. */
export function PullCard({label, wide, pull, head, foot, children}: {label: string; wide: boolean; pull: Pull; head: ReactNode; foot: ReactNode; children: ReactNode}) {
  if (wide) return <Card label={label}>{head}{children}{foot}</Card>
  return (
    <PullSheet label={label} {...pull} head={<div className="flex flex-col gap-2.5 px-4 pb-2.5">{head}</div>} foot={<div className="flex flex-col gap-2.5 px-4 pb-4">{foot}</div>}>
      <div className="flex flex-col gap-2.5 px-4 pb-2.5">{children}</div>
    </PullSheet>
  )
}

const KIND = {
  main: 'bg-accent text-on-accent', soft: 'bg-surface-2 text-ink', bad: 'bg-surface-2 text-danger', cut: 'bg-danger text-on-danger', raised: 'bg-surface text-accent-text', plain: 'bg-transparent text-accent-text',
}
interface ButtonProps {
  text?: string
  /** what it is called when it shows only an icon */
  label?: string
  icon?: ReactNode
  /** the key that does the same, shown on a laptop */
  chip?: string
  kind?: keyof typeof KIND
  small?: boolean
  disabled?: boolean
  expanded?: boolean
  className?: string
  onClick: () => void
}
export function DockButton({text, label, icon, chip, kind = 'soft', small, disabled, expanded, className = '', onClick}: ButtonProps) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-expanded={expanded} aria-keyshortcuts={chip}
      className={`flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-btn border-0 ${text ? 'px-3.5' : 'px-3'} text-callout font-semibold active:opacity-70 disabled:opacity-40 md:text-subhead ${small ? 'min-h-[44px] md:min-h-[36px]' : 'min-h-[48px] md:min-h-[44px]'} ${expanded ? 'bg-accent-tint text-ink' : KIND[kind]} ${RING} ${className}`}>
      {icon}
      {text && <span>{text}</span>}
      {chip && <Chip onColour={kind === 'main' && !expanded}>{chip}</Chip>}
    </button>
  )
}
const Chip = ({children, onColour}: {children: ReactNode; onColour?: boolean}) => (
  <kbd aria-hidden="true" className={`hidden min-w-[18px] rounded px-1 text-center font-sans text-caption font-semibold md:inline-block ${onColour ? 'bg-[color-mix(in_srgb,var(--on-accent)_24%,transparent)]' : 'bg-[color-mix(in_srgb,var(--ink)_9%,transparent)]'}`}>{children}</kbd>
)

/** One line of the phone's "More" list. */
export function MoreRow({text, icon, disabled, onClick}: {text: string; icon: ReactNode; disabled?: boolean; onClick: () => void}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={`flex min-h-[48px] items-center gap-3 rounded-btn border-0 bg-transparent px-1 text-left text-callout font-semibold text-ink active:opacity-70 disabled:opacity-40 ${RING}`}>
      {icon}<span>{text}</span>
    </button>
  )
}

/** The Official mark of these files as one switch; on approves them too, off leaves the approval. */
export function OfficialSwitch({rows, wide, disabled, onAction}: {rows: Row[]; wide: boolean; disabled: boolean; onAction: (a: 'official' | 'unofficial') => void}) {
  const {t} = useLang()
  const on = markOf(rows)
  return <DockSwitch on={on} text={t('studio.do.official')} icon={<StarIcon/>} chip="O" wide={wide} disabled={disabled} onChange={() => onAction(on ? 'unofficial' : 'official')}/>
}

/** A switch: a button-like box on a laptop, a line of the "More" list on a phone. */
export function DockSwitch({on, text, icon, chip, wide, small, disabled, onChange}: {on: boolean; text: string; icon: ReactNode; chip?: string; wide: boolean; small?: boolean; disabled?: boolean; onChange: (on: boolean) => void}) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}
      className={`flex items-center border-0 font-semibold text-ink active:opacity-70 disabled:opacity-40 ${RING} ${wide ? `${small ? 'min-h-[36px]' : 'min-h-[44px]'} shrink-0 gap-2 rounded-btn bg-surface-2 pl-3.5 pr-2.5 text-subhead` : 'min-h-[48px] w-full gap-3 rounded-btn bg-transparent px-1 text-left text-callout'}`}>
      {!wide && icon}
      <span className={wide ? '' : 'flex-1'}>{text}</span>
      {wide && chip && <Chip>{chip}</Chip>}
      <span aria-hidden="true" className={`flex h-[26px] w-[44px] shrink-0 rounded-full p-0.5 transition-colors motion-reduce:transition-none ${on ? 'bg-accent' : 'bg-field-border'}`}>
        <span className={`h-[22px] w-[22px] rounded-full bg-on-accent transition-transform motion-reduce:transition-none ${on ? 'translate-x-[18px]' : ''}`}/>
      </span>
    </button>
  )
}

export const Badge = ({text, tint}: {text: string; tint: keyof typeof TINT}) => (
  <span className={`shrink-0 rounded-sm px-2 py-0.5 text-footnote font-semibold ${TINT[tint]}`}>{text}</span>
)

/** What just happened, with Undo when it can be taken back, or what went wrong. */
export function Notice({text, problem, busy, onUndo, onClose}: {text: string; problem: boolean; busy: boolean; onUndo?: () => void; onClose: () => void}) {
  const {t} = useLang()
  return (
    <div role={problem ? 'alert' : 'status'} className="pointer-events-auto flex min-h-[48px] max-w-full items-center gap-1 rounded-tile bg-live py-0.5 pl-4 pr-1.5 text-subhead text-on-live shadow-control">
      <span className="min-w-0 pr-2">{text}</span>
      {onUndo && (
        <button type="button" disabled={busy} onClick={onUndo}
          className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-btn border-0 bg-transparent px-2.5 text-subhead font-bold text-[#8cc3ff] active:opacity-70 disabled:opacity-40 ${RING}`}>
          {t('studio.undo')}
          <kbd aria-hidden="true" className="hidden rounded bg-[color-mix(in_srgb,var(--on-live)_18%,transparent)] px-1 font-sans text-caption font-semibold md:inline-block">Z</kbd>
        </button>
      )}
      <button type="button" onClick={onClose} aria-label={t('studio.card.close')} className={`grid h-11 w-9 shrink-0 place-items-center rounded-btn border-0 bg-transparent text-on-live-2 active:opacity-70 ${RING}`}><CloseIcon size={18}/></button>
    </div>
  )
}

/** A round-less icon button of 44 px: the arrows and the cross in the head of a card. */
export function HeadButton({label, disabled, quiet, expanded, onClick, children}: {label: string; disabled?: boolean; quiet?: boolean; expanded?: boolean; onClick: () => void; children: ReactNode}) {
  return (
    <button type="button" aria-label={label} title={label} aria-expanded={expanded} disabled={disabled} onClick={onClick}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-btn border-0 bg-transparent p-0 active:opacity-70 disabled:opacity-35 ${quiet ? 'text-ink-2' : 'text-accent-text'} ${RING}`}>{children}</button>
  )
}

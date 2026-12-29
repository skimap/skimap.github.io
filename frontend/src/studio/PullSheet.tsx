// A sheet at the bottom of the studio's map on a phone. It takes only the height its content needs, and pulls down to
// its head and foot, so that the map gets the rest.
import {useRef, type CSSProperties, type MouseEvent, type ReactNode} from 'react'
import {useLang} from '../i18n'
import {HALF, MOST, usePull, type SheetSize} from './usePull'

export type {SheetSize}

interface Props {
  as?: 'section' | 'aside'
  label: string
  size: SheetSize
  onSize: (s: SheetSize) => void
  /** a list: half of the screen, or most of it. Without it: a card, all of it or small. */
  half?: boolean
  /** a list: its large size is that high even with little in it, so that what is found stays above the keyboard */
  fill?: boolean
  /** always seen, also when small */
  head: ReactNode
  foot?: ReactNode
  /** px at the bottom that something else lies over */
  below?: number
  className?: string
  /** how much of the sheet shows, told when it starts to go there */
  onRest?: (height: number, size: SheetSize) => void
  children?: ReactNode
}

const SHADOW = 'shadow-[0_90px_0_0_var(--surface),0_180px_0_0_var(--surface),0_270px_0_0_var(--surface),0_360px_0_0_var(--surface),0_-2px_12px_var(--scrim-shadow)]'

export function PullSheet({as: Box = 'section', label, size, onSize, half = false, fill = false, head, foot, below = 0, className = '', onRest, children}: Props) {
  const {t} = useLang()
  const sheet = useRef<HTMLElement>(null), headBox = useRef<HTMLDivElement>(null), footBox = useRef<HTMLDivElement>(null)
  const moving = usePull({sheet, head: headBox, foot: footBox, size, onSize, half, below, onRest})
  const small = size === 'small' && !moving
  const high = moving || size === 'large'
  const style: CSSProperties = half ? {maxHeight: `${(high ? MOST : HALF) * 100}%`, ...(fill && high ? {minHeight: `${MOST * 100}%`} : {})} : {}
  /** The whole small head opens the sheet, beside its own buttons. */
  const onHead = (e: MouseEvent) => { if (size === 'small' && !(e.target as HTMLElement).closest('button, a, input')) onSize('medium') }
  return (
    <Box ref={sheet} aria-label={label} data-pull="" data-moving={moving ? '' : undefined} style={style}
      className={`pointer-events-auto flex w-full flex-col overflow-hidden rounded-t-sheet bg-surface text-ink ${SHADOW} ${half ? 'absolute inset-x-0 bottom-0' : 'max-h-[calc(100dvh-72px)]'} ${className}`}>
      <div ref={headBox} data-part="head" onClick={onHead} className="relative shrink-0 pt-3">
        <button type="button" aria-label={t('sheet.resize')} aria-expanded={size !== 'small'} onClick={() => onSize(size === 'medium' ? 'small' : 'medium')}
          className="group absolute left-1/2 top-0 z-[2] grid h-6 w-16 -translate-x-1/2 justify-center border-0 bg-transparent p-0 pt-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text">
          <span aria-hidden="true" className="block h-[5px] w-9 rounded-full bg-separator group-active:bg-ink-2"/>
        </button>
        {head}
      </div>
      <div data-part="body" className={`flex min-h-0 flex-col ${small ? 'invisible h-0 flex-none overflow-hidden' : 'flex-auto overflow-y-auto overscroll-contain'}`}>{children}</div>
      {foot && <div ref={footBox} data-part="foot" className="relative z-[1] shrink-0 bg-surface">{foot}</div>}
      {below > 0 && <div data-part="below" className="shrink-0" style={{height: below}}/>}
    </Box>
  )
}

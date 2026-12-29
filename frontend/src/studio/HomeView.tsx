// The studio's first page: the map, and over it a panel (a sheet from the bottom on a phone) with what there is to do,
// the history and the bin. What the panel shows comes as its children.
import {useMemo, useRef, useState, type ReactNode} from 'react'
import {useLang, type StringKey} from '../i18n'
import type {Manifest} from '../map/manifest'
import {BinIcon, HistoryIcon, MoreIcon, TodoIcon} from '../ui/icons'
import {Segmented} from '../ui/Segmented'
import type {Role} from './api'
import {DockButton, HeadButton} from './dock'
import HomeMap from './HomeMap'
import {waitingIn, type ResortRow} from './ResortList'
import {useWide} from './useWide'

export type HomeTab = 'list' | 'changes' | 'bin'

export interface HomeViewProps {
  manifest: Manifest
  role: Role
  view: HomeTab
  rows: ResortRow[]
  /** where the resorts are; empty until it is known */
  places: ReadonlyMap<string, [number, number]>
  /** a search is on: the sheet of a phone gives it more room */
  tall?: boolean
  children: ReactNode
  onView: (view: HomeTab) => void
  onOpen?: (resort: string) => void
  onSignOut: () => void
}

const ROLE_TEXT = {owner: 'studio.role.owner', editor: 'studio.role.editor'} as const
const TABS = [
  {view: 'list', text: 'studio.home.todo', Icon: TodoIcon}, {view: 'changes', text: 'studio.home.history', Icon: HistoryIcon}, {view: 'bin', text: 'studio.binTitle', Icon: BinIcon},
] as const satisfies {view: HomeTab; text: StringKey; Icon: unknown}[]

export function HomeView({manifest, role, view, rows, places, tall, children, onView, onOpen, onSignOut}: HomeViewProps) {
  const {t, lang} = useLang()
  const wide = useWide()
  const [menu, setMenu] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const dots = useMemo(() => rows.flatMap(r => {
    const at = r.resort !== null ? places.get(r.resort) : undefined
    return at ? [{resort: r.resort!, at, waiting: waitingIn(r)}] : []
  }), [rows, places])
  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      <HomeMap manifest={manifest} lang={lang} dots={dots} onOpen={resort => onOpen?.(resort)}
        padding={() => wide ? {top: 60, right: 60, left: 408 + 60, bottom: 60} : {top: 40, right: 32, left: 32, bottom: 24 + (panel.current?.offsetHeight ?? 0)}}/>
      <section ref={panel} aria-label={t('studio.title')} className={`absolute flex flex-col overflow-hidden bg-surface ${wide ? 'bottom-4 left-4 top-4 w-[376px] rounded-sheet shadow-[0_6px_24px_var(--scrim-shadow)]'
        : `inset-x-0 bottom-0 rounded-t-sheet shadow-sheet ${tall ? 'top-[12%]' : 'top-[35%]'}`}`}>
        <header className="relative flex shrink-0 items-center gap-2 pl-4 pr-1.5 pt-1 md:pt-2" onKeyDown={e => { if (e.key === 'Escape') setMenu(false) }}>
          <p className="m-0 min-w-0 flex-1 text-subhead text-ink-2"><b className="mr-2 font-bold text-ink md:text-headline">{t('studio.title')}</b><span>{t(ROLE_TEXT[role])}</span></p>
          <HeadButton label={t('studio.home.account')} quiet expanded={menu} onClick={() => setMenu(m => !m)}><MoreIcon/></HeadButton>
          {menu && (
            <div className="absolute right-3 top-full z-10 rounded-tile bg-surface p-1 shadow-control">
              <DockButton kind="plain" text={t('day.signOut')} onClick={onSignOut}/>
            </div>
          )}
        </header>
        {wide && (
          <div className="shrink-0 px-4 pt-1.5">
            <Segmented label={t('studio.title')} value={view} onChange={onView} options={TABS.map(x => ({value: x.view, label: t(x.text)}))}/>
          </div>
        )}
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</main>
        {!wide && (
          <nav aria-label={t('studio.title')} className="flex shrink-0 border-t border-separator">
            {TABS.map(({view: v, text, Icon}) => (
              <button key={v} type="button" aria-current={v === view ? 'page' : undefined} onClick={() => onView(v)}
                className={`flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 border-0 bg-transparent text-caption font-semibold active:opacity-70 ${v === view ? 'text-accent-text' : 'text-ink-2'}`}>
                <Icon size={24}/><span>{t(text)}</span>
              </button>
            ))}
          </nav>
        )}
      </section>
    </div>
  )
}

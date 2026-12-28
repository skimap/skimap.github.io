// The action bar across the top: back to the resorts, the resort name and its file count, the selection
// count, then one button per action with its key chip. An action that applies to none of the selection is off.
import {format, useLang, type StringKey} from '../i18n'
import type {Row} from './listModel'
import {KEY_CHIP, type Action} from './shortcuts'

type Batch = 'approve' | 'bin' | 'hide' | 'official' | 'unofficial'
export const BATCH_ACTIONS: Batch[] = ['approve', 'bin', 'hide', 'official', 'unofficial']

const LABEL = {
  approve: 'studio.do.approve', bin: 'studio.do.bin', hide: 'studio.do.hide', official: 'studio.do.official', unofficial: 'studio.do.unofficial',
  undo: 'studio.act.undo', prev: 'studio.do.prev', next: 'studio.do.next',
} as const satisfies Partial<Record<Action, StringKey>>

/** Whether an action changes anything on this file: a binned file takes none; an approved one is not approved again. */
export function applies(action: Batch, r: Row): boolean {
  if (r.state === 'bin') return false
  switch (action) {
    case 'approve': return !r.checked
    case 'bin': return true
    case 'hide': return !r.hidden
    case 'official': return !r.official || r.hidden
    case 'unofficial': return !!r.official
  }
}

/** Which call an action makes: one file's Approve or Bin has its own route; Hide, Official and Unofficial (which have
 *  no single-file route for an unreported file) and anything on several files are one batch. */
export function callFor(action: Batch, count: number): 'track' | 'batch' {
  return count === 1 && (action === 'approve' || action === 'bin') ? 'track' : 'batch'
}

/** The files an action acts on: the selection, or the open file when nothing is ticked. */
export function targetsOf(rows: Row[], selection: string[], current: Row | null): Row[] {
  if (selection.length === 0) return current ? [current] : []
  const wanted = new Set(selection)
  return rows.filter(r => wanted.has(r.id))
}

interface Props {
  selection: string[]
  /** every file of the resort, to tell what the selection already is */
  rows: Row[]
  current: Row | null
  busy: boolean
  title: string
  /** how many files the resort has */
  count: number
  canUndo: boolean
  /** how many files "Approve clean files" would take */
  cleanCount?: number
  /** a slope section is open: only Approve and Hide apply, and they act on it */
  section?: {hidden: boolean} | null
  onBack: () => void
  /** open the "Approve clean files" dialog */
  onClean: () => void
  onAction: (a: Action) => void
}

export function ActionBar({selection, rows, current, busy, title, count, canUndo, cleanCount = 0, section, onBack, onClean, onAction}: Props) {
  const {t} = useLang()
  const targets = targetsOf(rows, selection, current)
  const enabled = (a: Batch) => section ? a === 'approve' || a === 'hide' : targets.some(r => applies(a, r))
  const btn = (a: keyof typeof LABEL, on: boolean, danger = false) => (
    <button key={a} type="button" disabled={busy || !on} onClick={() => onAction(a)}
      className={`flex min-h-[36px] items-center gap-2 rounded-btn border-0 bg-surface-2 px-3 text-subhead font-semibold disabled:opacity-40 ${danger ? 'text-danger' : 'text-ink'}`}>
      <span>{t(LABEL[a])}</span>
      {KEY_CHIP[a] && <kbd className="rounded border border-separator bg-surface px-1 font-sans text-footnote text-ink-2">{KEY_CHIP[a]}</kbd>}
    </button>
  )
  return (
    <header className="flex min-h-[52px] flex-wrap items-center gap-2 border-b border-separator bg-surface px-3 py-1">
      <button type="button" onClick={onBack} className="min-h-[36px] border-0 bg-transparent px-1 text-subhead font-semibold text-accent-text">{t('studio.bar.back')}</button>
      <h1 className="m-0 min-w-0 max-w-[16rem] truncate text-headline">{title}</h1>
      <span className="rounded-full bg-surface-2 px-2 text-footnote tabular-nums text-ink-2">{format(t('studio.bar.files'), {n: count})}</span>
      {selection.length > 0 && <span aria-live="polite" className="text-subhead tabular-nums text-ink-2">{format(t('studio.list.selected'), {n: selection.length})}</span>}
      <div role="toolbar" aria-label={t('studio.bar.actions')} className="ml-auto flex flex-wrap items-center gap-2">
        {BATCH_ACTIONS.map(a => btn(a, enabled(a), a === 'bin'))}
        {btn('undo', canUndo)}
        {btn('prev', !section && rows.length > 0)}
        {btn('next', !section && rows.length > 0)}
        <button type="button" disabled={busy || !!section || cleanCount === 0} onClick={onClean}
          className="min-h-[36px] rounded-btn border-0 bg-ok px-3 text-subhead font-semibold text-white disabled:opacity-40">{t('studio.do.clean')}</button>
      </div>
    </header>
  )
}

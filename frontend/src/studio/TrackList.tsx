// The files of a resort: three chips with counts, a search, the waiting files in two groups (what needs a look, and what
// has nothing wrong, with one button to approve it all) or the others by day. Only the rows on screen exist.
// Click opens, the box ticks, shift-click ranges, ctrl/cmd-click adds.
import {useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent} from 'react'
import {useLang, type StringKey} from '../i18n'
import {formatDate} from '../map/descents'
import {fieldClass} from '../ui/field'
import {CheckIcon, HideIcon, StarIcon} from '../ui/icons'
import {decimal} from '../ui/num'
import {currentTextScale} from '../ui/textScale'
import {DockButton} from './dock'
import {
  cleanRows, clickSelect, filterCounts, filterRows, flatten, groupFiles, isTypingTarget, moveSelection, needsLook, offsetsOf, selectAllFiltered, selectRange, shortDate,
  timeOf, trackName, visibleOrder, waits, windowRows, FILTERS, type Filter, type Group, type Item, type Row,
} from './listModel'

export interface TrackListProps {
  rows: Row[]
  filter: Filter
  query: string
  /** the ticked files */
  selected: ReadonlySet<string>
  /** files that stay in the list although a change took them out of the chip */
  keep?: ReadonlySet<string>
  /** the row the card shows, and where a shift-click starts */
  current: string | null
  wide: boolean
  busy: boolean
  onFilter: (f: Filter) => void
  onQuery: (q: string) => void
  /** `several`: files are being ticked, rather than one opened */
  onSelect: (ids: Set<string>, current: string | null, several: boolean) => void
  onApproveAll: (ids: string[]) => void
  /** back to the first page, once nothing is left to do here */
  onBack: () => void
}

const FILTER_KEY = {todo: 'studio.list.filter.todo', done: 'studio.list.filter.done', all: 'studio.list.filter.all'} as const satisfies Record<Filter, StringKey>
const WARN_KEY = {jump: 'studio.list.warn.jump', fast: 'studio.card.warn.fast', outside: 'studio.card.warn.outside', cleaned: 'studio.card.warn.cleaned'} as const satisfies Record<string, StringKey>
const WARN_ORDER = ['jump', 'fast', 'outside', 'cleaned'] as const
const FIRST_VIEWPORT = 640
/** Room under the last row on a phone, where the notice with Undo stands over the list. */
const NOTICE_H = 64

/** Whether a row has a third line, which says why the file waits. */
const hasReason = (r: Row) => waits(r) && needsLook(r)
/** The heights of the list's lines in px, which follow the phone's text size: the rows are placed by these. */
const heightOf = (item: Item, wide: boolean, ts: number): number => item.kind === 'head' ? Math.max(wide ? 40 : 44, Math.ceil(20 * ts + 16))
  : Math.max(wide ? 54 : 60, Math.ceil(39 * ts + 14)) + (hasReason(item.row) ? Math.ceil(18 * ts) : 0)

export function TrackList({rows, filter, query, selected, keep, current, wide, busy, onFilter, onQuery, onSelect, onApproveAll, onBack}: TrackListProps) {
  const {t, lang} = useLang()
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportH, setViewportH] = useState(FIRST_VIEWPORT)
  const [ts, setTs] = useState(currentTextScale)
  const scroller = useRef<HTMLDivElement>(null)
  /** the rows begin here: on a phone the search box scrolls away above them */
  const list = useRef<HTMLDivElement>(null)
  // Where Shift+Arrow ranges start while the focus (`current`) moves; every selection change not made by an arrow key resets it.
  const anchorRef = useRef<{anchor: string; focus: string} | null>(null)

  const counts = useMemo(() => filterCounts(rows), [rows])
  const filtered = useMemo(() => filterRows(rows, filter, query, keep), [rows, filter, query, keep])
  const flat = useMemo(() => flatten(groupFiles(filtered, filter)), [filtered, filter])
  const order = useMemo(() => visibleOrder(flat), [flat])
  const heights = useMemo(() => flat.map(i => heightOf(i, wide, ts)), [flat, wide, ts])
  const offsets = useMemo(() => offsetsOf(heights), [heights])
  const win = windowRows(offsets, scrollTop - (list.current?.offsetTop ?? 0), viewportH)

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => { setViewportH(el.clientHeight || FIRST_VIEWPORT); setTs(currentTextScale()) }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const reveal = (id: string | null) => {
    const el = scroller.current
    const at = id === null ? -1 : flat.findIndex(i => i.kind === 'row' && i.row.id === id)
    if (!el || at < 0) return
    const y = (list.current?.offsetTop ?? 0) + offsets[at]
    if (y < el.scrollTop) el.scrollTop = y
    else if (y + heights[at] > el.scrollTop + el.clientHeight) el.scrollTop = y + heights[at] - el.clientHeight
  }
  // A track picked on the map, or the next one of the queue, brings its row into view.
  const latest = useRef(reveal)
  latest.current = reveal
  useEffect(() => latest.current(current), [current])

  const selectAll = () => { const r = selectAllFiltered(filtered, current); anchorRef.current = null; onSelect(r.ids, r.current, true) }
  const pick = (id: string, mod: {shift: boolean; toggle: boolean}) => {
    const r = clickSelect(order, current, id, selected, mod)
    anchorRef.current = r.anchor !== null && r.current !== null ? {anchor: r.anchor, focus: r.current} : null
    onSelect(r.ids, r.current, mod.shift || mod.toggle)
  }
  /** The box of a row: only the boxes count, so the open file is not ticked along. */
  const tick = (id: string) => {
    anchorRef.current = {anchor: id, focus: id}
    onSelect(selectRange(order, null, id, selected, 'toggle'), id, true)
  }
  const move = (step: number, extend: boolean) => {
    const a = anchorRef.current
    const r = moveSelection(order, a && a.focus === current ? a.anchor : current, current, step, extend)
    if (!r) return
    anchorRef.current = {anchor: r.anchor, focus: r.current}
    onSelect(r.ids, r.current, extend)
    reveal(r.current)
  }
  // Keys typed into the search box (or any field) belong to it, not to the list.
  const onKeyDown = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target as HTMLInputElement)) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll() }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1, e.shiftKey) }
  }

  const allDone = filter === 'todo' && query === '' && flat.length === 0
  const search = !allDone && (
    <input type="search" value={query} placeholder={t('studio.list.search')} aria-label={t('studio.list.search')}
      onChange={e => onQuery(e.target.value)}
      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onQuery('') }} className={fieldClass}/>
  )
  const renderHead = (g: Group, height: number) => {
    const clean = g.kind === 'clean' ? cleanRows(g.rows) : []
    const title = g.kind === 'look' ? t('studio.list.look') : g.kind === 'clean' ? t('studio.list.clean')
      : g.label === null ? t('studio.list.noDate') : formatDate(g.label, lang) ?? g.label
    return (
      <div key={g.key} style={{height}} className="box-border flex items-center justify-between gap-2 border-0 border-t border-solid border-separator bg-surface-2 pl-4 pr-1">
        <h2 className="m-0 min-w-0 truncate text-subhead font-semibold text-ink">{title} <span className="font-medium tabular-nums text-ink-2">{g.rows.length}</span></h2>
        {clean.length > 0 && (
          <button type="button" disabled={busy} onClick={() => onApproveAll(clean.map(r => r.id))}
            className="h-full shrink-0 whitespace-nowrap rounded-btn border-0 bg-transparent px-3 text-subhead font-semibold text-accent-text active:opacity-70 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text">
            {t('studio.list.approveAll')}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <div className="flex shrink-0 flex-col gap-2 px-4 pb-2 md:pb-3">
        <div role="group" aria-label={t('studio.list.filters')} className="flex flex-wrap gap-1">
          {FILTERS.map(f => (
            <button key={f} type="button" onClick={() => onFilter(f)} aria-pressed={f === filter}
              className={`min-h-[44px] rounded-full border-0 px-3.5 text-subhead font-semibold tabular-nums active:opacity-70 md:min-h-[36px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${f === filter ? 'bg-accent-tint text-accent-text' : 'bg-transparent text-ink-2'}`}>
              {t(FILTER_KEY[f])} {counts[f]}
            </button>
          ))}
        </div>
        {wide && search}
      </div>
      <div ref={scroller} onScroll={e => setScrollTop(e.currentTarget.scrollTop)} className="relative min-h-0 flex-1 overflow-y-auto">
        {!wide && search && <div className="px-4 pb-3">{search}</div>}
        {allDone ? (
          <div className="flex flex-col items-start gap-3 px-4 py-5">
            <p role="status" className="m-0 text-body font-semibold text-ink">{t('studio.list.allDone')}</p>
            <DockButton kind="main" text={t('studio.list.toHome')} onClick={onBack}/>
          </div>
        ) : flat.length === 0 ? <p className="m-0 px-4 py-3 text-callout text-ink-2">{t('studio.list.empty')}</p> : (
          <div ref={list} role="listbox" aria-multiselectable="true" aria-label={t('studio.list.files')} tabIndex={0}
            className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text" style={{paddingTop: win.padTop, paddingBottom: win.padBottom + (wide ? 0 : NOTICE_H)}}>
            {flat.slice(win.start, win.end).map((item, i) => {
              const height = heights[win.start + i]
              return item.kind === 'head' ? renderHead(item.group, height) : (
                <RowView key={item.key} row={item.row} height={height} dated={filter === 'todo'} ticked={selected.has(item.row.id)}
                  current={selected.size === 0 && item.row.id === current}
                  onClick={e => pick(item.row.id, {shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey})} onTick={() => tick(item.row.id)}/>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

interface RowProps {
  row: Row
  height: number
  /** the row says its day, because its group does not */
  dated: boolean
  ticked: boolean
  current: boolean
  onClick: (e: MouseEvent) => void
  onTick: () => void
}
function RowView({row, height, dated, ticked, current, onClick, onTick}: RowProps) {
  const {t, lang} = useLang()
  const name = trackName(row, t)
  const date = shortDate(row.date, lang) ?? t('studio.list.noDate')
  const about = [dated && date, timeOf(row), typeof row.km === 'number' && `${decimal(row.km, 1, lang)}\u00a0km`, row.state === 'unsorted' && t('studio.card.offMap')].filter(Boolean).join(' · ')
  const wrong = [row.reported && t('studio.list.reported'), ...WARN_ORDER.map(w => row.warnings?.includes(w) && t(WARN_KEY[w]))].filter(Boolean).join(', ')
  return (
    <div role="option" aria-selected={ticked} aria-current={current ? 'true' : undefined} onClick={onClick} style={{height}}
      className={`box-border flex cursor-default select-none border-0 border-t border-solid border-separator text-ink ${ticked || current ? 'bg-accent-tint' : 'active:bg-surface-2'}`}>
      <label onClick={e => e.stopPropagation()} className="relative grid w-12 shrink-0 place-items-center">
        <input type="checkbox" checked={ticked} onChange={onTick} aria-label={name}
          className="peer m-0 h-[22px] w-[22px] appearance-none rounded-[7px] border-2 border-solid border-field-border bg-surface checked:border-accent checked:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text"/>
        <span aria-hidden="true" className="pointer-events-none absolute hidden text-on-accent peer-checked:block"><CheckIcon size={16}/></span>
      </label>
      <div className="flex min-w-0 flex-1 flex-col justify-center pr-3">
        <span className="flex items-center gap-1.5">
          <span className={`min-w-0 truncate text-callout ${current ? 'font-bold' : 'font-semibold'}`} title={row.label ?? row.id}>{name}</span>
          {row.official && <span role="img" aria-label={t('studio.do.official')} title={t('studio.do.official')} className="shrink-0 text-warn"><StarIcon size={16}/></span>}
          {row.hidden && <span role="img" aria-label={t('studio.card.hidden')} title={t('studio.card.hidden')} className="shrink-0 text-ink-2"><HideIcon size={16}/></span>}
        </span>
        <span className="truncate text-footnote tabular-nums text-ink-2">{about || date}</span>
        {hasReason(row) && <span className={`truncate text-footnote ${wrong ? 'font-semibold text-danger' : 'text-ink-2'}`}>{wrong || t('studio.list.edited')}</span>}
      </div>
    </div>
  )
}

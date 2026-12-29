// The resort's files: filter chips with counts, a search box, season and day groups, and 32 px rows
// that only exist for what is on screen. Click selects, shift-click ranges, ctrl/cmd-click toggles.
import {useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent} from 'react'
import {format, useLang, type StringKey} from '../i18n'
import {decimal} from '../ui/num'
import {formatDate} from '../map/descents'
import {
  clickSelect, filterCounts, filterRows, flatten, groupRows, isTypingTarget, moveSelection, selectAllFiltered, FILTERS, ROW_H, timeOf, trackName, visibleOrder, windowRows,
  type Filter, type Item, type Row,
} from './listModel'

export interface TrackListProps {
  rows: Row[]
  filter: Filter
  query: string
  selected: ReadonlySet<string>
  /** the row the panel shows, and where a shift-click starts */
  current: string | null
  onFilter: (f: Filter) => void
  onQuery: (q: string) => void
  /** `several`: files are being ticked, rather than one opened */
  onSelect: (ids: Set<string>, current: string | null, several: boolean) => void
}

const FILTER_KEY = {
  new: 'studio.list.filter.new', reported: 'studio.list.filter.reported', warnings: 'studio.list.filter.warnings',
  approved: 'studio.list.filter.approved', official: 'studio.list.filter.official', all: 'studio.list.filter.all',
} as const satisfies Record<Filter, StringKey>
const WARN_KEY = {jump: 'studio.list.warn.jump', fast: 'studio.list.warn.fast', outside: 'studio.list.warn.outside'} as const satisfies Record<string, StringKey>
const WARN_ORDER = ['jump', 'fast', 'outside'] as const
const FIRST_VIEWPORT = 640

export function TrackList({rows, filter, query, selected, current, onFilter, onQuery, onSelect}: TrackListProps) {
  const {t, lang} = useLang()
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportH, setViewportH] = useState(FIRST_VIEWPORT)
  const scroller = useRef<HTMLDivElement>(null)
  // Where Shift+Arrow ranges start while the focus (`current`) moves; every selection change not made by an arrow key resets it.
  const anchorRef = useRef<{anchor: string; focus: string} | null>(null)

  const counts = useMemo(() => filterCounts(rows), [rows])
  const filtered = useMemo(() => filterRows(rows, filter, query), [rows, filter, query])
  const flat = useMemo(() => flatten(groupRows(filtered), collapsed), [filtered, collapsed])
  const order = useMemo(() => visibleOrder(flat), [flat])
  const win = windowRows(flat, scrollTop, viewportH)

  // ResortView prunes the selection to the visible rows on a chip or search change; this only guards a stale prop.
  const hiddenSelected = useMemo(() => {
    const shown = new Set(filtered.map(r => r.id))
    let n = 0
    for (const id of selected) if (!shown.has(id)) n++
    return n
  }, [filtered, selected])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => setViewportH(el.clientHeight || FIRST_VIEWPORT)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // A track picked on the map brings its row into view.
  const flatRef = useRef(flat)
  flatRef.current = flat
  useEffect(() => {
    const el = scroller.current
    const at = current === null ? -1 : flatRef.current.findIndex(i => i.kind === 'row' && i.row.id === current)
    if (!el || at < 0) return
    const y = at * ROW_H
    if (y < el.scrollTop) el.scrollTop = y
    else if (y + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW_H - el.clientHeight
  }, [current])

  const toggleGroup = (key: string) => setCollapsed(prev => {
    const next = new Set(prev)
    if (!next.delete(key)) next.add(key)
    return next
  })
  const selectAll = () => { const r = selectAllFiltered(filtered, current); anchorRef.current = null; onSelect(r.ids, r.current, true) }
  const clear = () => { anchorRef.current = null; onSelect(new Set(), null, false) }
  const pick = (id: string, mod: {shift: boolean; toggle: boolean}) => {
    const r = clickSelect(order, current, id, selected, mod)
    anchorRef.current = r.anchor !== null && r.current !== null ? {anchor: r.anchor, focus: r.current} : null
    onSelect(r.ids, r.current, mod.shift || mod.toggle)
  }
  const onRowClick = (id: string) => (e: MouseEvent) => pick(id, {shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey})

  const move = (step: number, extend: boolean) => {
    const a = anchorRef.current
    const r = moveSelection(order, a && a.focus === current ? a.anchor : current, current, step, extend)
    if (!r) return
    anchorRef.current = {anchor: r.anchor, focus: r.current}
    onSelect(r.ids, r.current, extend)
    const el = scroller.current
    const y = flat.findIndex(i => i.kind === 'row' && i.row.id === r.current) * ROW_H
    if (el && y < el.scrollTop) el.scrollTop = y
    else if (el && y + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW_H - el.clientHeight
  }
  // Keys typed into the search box (or any field) belong to it, not to the list.
  const onKeyDown = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target as HTMLInputElement)) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll() }
    else if (e.key === 'Escape') clear()
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1, e.shiftKey) }
  }

  const dayLabel = (label: string | null) => label === null ? t('studio.list.noDate') : formatDate(label, lang) ?? label

  const renderItem = (item: Item) => {
    if (item.kind === 'row') return <RowView key={item.key} row={item.row} selected={selected.has(item.row.id)}
      current={item.row.id === current} onClick={onRowClick(item.row.id)} onCheck={() => pick(item.row.id, {shift: false, toggle: true})}/>
    const title = item.kind === 'season' ? item.season ?? t('studio.list.noDate') : dayLabel(item.label)
    return (
      <button key={item.key} type="button" onClick={() => toggleGroup(item.key)} aria-expanded={!item.collapsed}
        title={t(item.collapsed ? 'studio.list.expand' : 'studio.list.collapse')}
        className={`flex h-8 w-full items-center gap-2 border-0 px-2 text-left text-footnote text-ink ${item.kind === 'season'
          ? 'bg-surface-2 font-semibold' : 'bg-transparent pl-4 font-medium'}`}>
        <span aria-hidden="true" className="w-3 text-ink-2">{item.collapsed ? '▸' : '▾'}</span>
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="tabular-nums text-ink-2">{item.count}</span>
      </button>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown}>
      <div className="shrink-0 border-b border-separator p-2">
        <div role="group" aria-label={t('studio.list.filters')} className="flex flex-wrap gap-1">
          {FILTERS.map(f => (
            <button key={f} type="button" onClick={() => onFilter(f)} aria-pressed={f === filter}
              className={`min-h-[32px] rounded-btn border-0 px-2 text-footnote text-ink ${f === filter ? 'bg-accent-tint font-semibold' : 'bg-surface-2'}`}>
              {t(FILTER_KEY[f])} <span className="tabular-nums text-ink-2">{counts[f]}</span>
            </button>
          ))}
        </div>
        <input type="search" value={query} placeholder={t('studio.list.search')} aria-label={t('studio.list.search')}
          onChange={e => onQuery(e.target.value)}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onQuery('') }}
          className="mt-2 box-border min-h-[36px] w-full rounded-btn border border-field-border bg-surface px-2 text-body text-ink"/>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-footnote text-ink-2">
          {filtered.length > 0 && (
            <button type="button" onClick={selectAll} className="min-h-[32px] border-0 bg-transparent p-0 text-footnote text-accent underline">
              {format(t('studio.list.selectAll'), {n: filtered.length})}
            </button>
          )}
          {selected.size > 0 && (
            <>
              <span className="tabular-nums">{format(t('studio.list.selected'), {n: selected.size})}</span>
              {hiddenSelected > 0 && <span className="tabular-nums">{format(t('studio.list.hiddenSel'), {n: hiddenSelected})}</span>}
              <button type="button" onClick={clear} className="min-h-[32px] border-0 bg-transparent p-0 text-footnote text-accent underline">
                {t('studio.list.clear')}
              </button>
            </>
          )}
        </div>
      </div>
      <div ref={scroller} onScroll={e => setScrollTop(e.currentTarget.scrollTop)} role="listbox" aria-multiselectable="true"
        aria-label={t('studio.list.files')} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto">
        {flat.length === 0
          ? <p className="m-0 p-3 text-subhead text-ink-2">{t('studio.list.empty')}</p>
          : (
            <div style={{paddingTop: win.padTop, paddingBottom: win.padBottom}}>
              {flat.slice(win.start, win.end).map(renderItem)}
            </div>
          )}
      </div>
    </div>
  )
}

function RowView({row, selected, current, onClick, onCheck}: {row: Row; selected: boolean; current: boolean; onClick: (e: MouseEvent) => void; onCheck: () => void}) {
  const {t, lang} = useLang()
  const name = trackName(row, t)
  const warns = WARN_ORDER.filter(w => row.warnings?.includes(w))
  return (
    <div role="option" aria-selected={selected} aria-current={current ? 'true' : undefined} onClick={onClick}
      className={`flex h-8 cursor-default select-none items-center gap-2 pl-6 pr-2 text-footnote text-ink ${selected ? 'bg-accent-tint' : ''} ${current ? 'font-semibold' : ''}`}>
      <input type="checkbox" checked={selected} onChange={onCheck} onClick={e => e.stopPropagation()}
        aria-label={name} className="m-0 h-4 w-4 shrink-0"/>
      <span className="w-10 shrink-0 tabular-nums text-ink-2">{timeOf(row)}</span>
      <span className="min-w-0 flex-1 truncate" title={row.label ?? row.id}>{name}</span>
      {warns.map(w => <span key={w} className="shrink-0 rounded-btn bg-surface-2 px-1 text-danger">{t(WARN_KEY[w])}</span>)}
      <span className="w-14 shrink-0 text-right tabular-nums text-ink-2">{typeof row.km === 'number' ? decimal(row.km, 1, lang) : ''}</span>
    </div>
  )
}

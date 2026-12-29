// The list on the studio's first page: the resorts where something waits, the most first, and the rest folded away.
import {useState} from 'react'
import {format, useLang} from '../i18n'
import type {ResortList} from '../day/clean'
import {fold, type EuArea} from '../map/euAreas'
import {ChevronIcon} from '../ui/icons'
import {fieldClass} from '../ui/field'
import type {ResortCount} from './api'
import {DockButton} from './dock'
import {byTown, type ResortTowns} from './resortTowns'
import type {SegTodoItem} from './segTodo'
import {useWide} from './useWide'

/** `reports` counts the reported slope sections too; `segments` is every section to review, those included. */
export interface ResortRow { resort: string | null; new: number; reports: number; unsorted: number; segments: number }

/** What a person has to look at there. Uncertain slope sections do not count: every resort has dozens. */
export const waitingIn = (r: ResortRow) => r.new + r.reports + r.unsorted

/** Server counts and slope sections joined by resort: most to do first, then most sections, then by name, Unknown last. */
export function resortRows(server: ResortCount[], sections: Pick<SegTodoItem, 'resort' | 'reason'>[]): ResortRow[] {
  const rows = new Map<string | null, ResortRow>(server.map(c => [c.resort, {...c, segments: 0}]))
  for (const {resort, reason} of sections) {
    const r = rows.get(resort) ?? {resort, new: 0, reports: 0, unsorted: 0, segments: 0}
    rows.set(resort, {...r, segments: r.segments + 1, reports: r.reports + (reason === 'reported' ? 1 : 0)})
  }
  return [...rows.values()].sort((a, b) => {
    if ((a.resort === null) !== (b.resort === null)) return a.resort === null ? 1 : -1
    return waitingIn(b) - waitingIn(a) || b.segments - a.segments || String(a.resort).localeCompare(String(b.resort), 'hu')
  })
}

export function splitRows<R extends ResortRow>(rows: R[]): {waiting: R[]; rest: R[]} {
  return {waiting: rows.filter(r => waitingIn(r) > 0),
    rest: rows.filter(r => waitingIn(r) === 0).sort((a, b) => String(a.resort ?? '\uffff').localeCompare(String(b.resort ?? '\uffff'), 'hu'))}
}

/** The rows a query finds: by name in the order they come, then by a town near them, nearest first, with that town. */
export function findRows(rows: ResortRow[], towns: ResortTowns, query: string): (ResortRow & {town?: string})[] {
  const q = fold(query.trim())
  if (q === '') return rows
  const byName = new Map(rows.map(r => [r.resort, r]))
  const near = byTown(rows.flatMap(r => r.resort === null ? [] : [r.resort]), towns, query)
  return [...rows.filter(r => r.resort !== null && fold(r.resort).includes(q)), ...near.map(n => ({...byName.get(n.resort)!, town: n.town}))]
}

/** Where each resort is, as [lon, lat]: the server's list first, else the area of that very name. */
export function placesOf(names: string[], centres: ResortList, areas: EuArea[]): Map<string, [number, number]> {
  const known = new Map<string, [number, number]>()
  for (const a of areas) if (!known.has(a.name)) known.set(a.name, [a.lon, a.lat])
  const listed = new Set<string>()
  for (const [name, lat, lon] of centres) if (!listed.has(name)) { listed.add(name); known.set(name, [lon, lat]) }
  return new Map(names.flatMap(n => { const at = known.get(n); return at ? [[n, at] as const] : [] }))
}

const NO_TOWNS: ResortTowns = new Map()

interface Props {
  rows: ResortRow[]
  /** the towns that find a resort too */
  towns?: ResortTowns
  query: string
  onQuery: (q: string) => void
  onOpen: (resort: string | null) => void
  /** open the resort and the first thing to do in it */
  onStart: (resort: string | null) => void
}

export function ResortListView({rows, towns = NO_TOWNS, query, onQuery, onOpen, onStart}: Props) {
  const {t} = useLang()
  const wide = useWide()
  const [unfolded, setUnfolded] = useState(false)
  const all = splitRows(rows), searching = query.trim() !== ''
  const {waiting, rest} = searching ? splitFound(findRows(rows, towns, query)) : all
  const n = all.waiting.reduce((sum, r) => sum + waitingIn(r), 0), m = all.waiting.length
  // On a phone the sheet stays small when nothing waits, so that the map is seen.
  const open = unfolded || searching || (m === 0 && wide)
  const nameOf = (resort: string | null) => resort ?? t('studio.unknownResort')
  const first = waiting[0] ?? rest[0]

  const line = (r: ResortRow & {town?: string}) => [
    r.resort === null && r.new + r.unsorted > 0 ? format(t('studio.home.noResort'), {n: r.new + r.unsorted}) : null,
    r.resort !== null && r.new > 0 ? format(t('studio.home.new'), {n: r.new}) : null,
    r.reports > 0 ? format(t('studio.home.reported'), {n: r.reports}) : null,
    r.resort !== null && r.unsorted > 0 ? format(t('studio.home.offMap'), {n: r.unsorted}) : null,
    waitingIn(r) === 0 && r.segments > 0 ? format(t('studio.home.sections'), {n: r.segments}) : null,
    r.town ?? null,
  ].filter(Boolean).join(' · ')
  const item = (r: ResortRow & {town?: string}) => {
    const about = line(r), count = waitingIn(r)
    return (
      <li key={r.resort ?? '\0unknown'} className="border-t border-separator">
        <button type="button" onClick={() => onOpen(r.resort)}
          className={`flex w-full items-center gap-3 border-0 bg-transparent px-4 py-2 text-left active:bg-surface-2 ${count > 0 ? 'min-h-[60px]' : 'min-h-[48px]'} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent-text`}>
          <span className="min-w-0 flex-1">
            <span className="block text-callout font-semibold text-ink [overflow-wrap:anywhere]">{nameOf(r.resort)}</span>
            {about && <span className="block text-subhead text-ink-2">{about}</span>}
          </span>
          {count > 0 && <span className="min-w-[32px] shrink-0 rounded-full bg-accent-tint px-2 py-1 text-center text-callout font-bold tabular-nums text-accent-text">{count}</span>}
        </button>
      </li>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-3 px-4 pb-3 pt-1 md:pt-4">
        <h1 className="m-0 text-title font-bold text-ink">
          {m === 0 ? t('studio.home.done') : n === 1 ? t('studio.home.one') : format(t(m === 1 ? 'studio.home.many' : 'studio.home.places'), {n, m})}</h1>
        {m > 0 && <DockButton kind="main" className="w-full" text={format(t('studio.home.start'), {name: nameOf(all.waiting[0].resort)})} onClick={() => onStart(all.waiting[0].resort)}/>}
        <input type="search" value={query} onChange={e => onQuery(e.target.value)} placeholder={t('studio.search')} aria-label={t('studio.search')}
          onKeyDown={e => { if (e.key === 'Enter' && searching && first) onOpen(first.resort); if (e.key === 'Escape') onQuery('') }}
          className={fieldClass}/>
      </div>
      {searching && !first && <p role="status" className="m-0 px-4 py-2 text-subhead text-ink-2">{t('studio.home.notFound')}</p>}
      <ul className="m-0 list-none p-0">{waiting.map(item)}</ul>
      {rest.length > 0 && (
        <>
          {/* Nothing to unfold while searching, or when these are all there is. */}
          {searching || (m === 0 && wide) ? null : (
            <button type="button" aria-expanded={open} onClick={() => setUnfolded(u => !u)}
              className="flex min-h-[48px] w-full items-center justify-between gap-2 border-0 border-t border-solid border-separator bg-surface-2 px-4 text-left text-subhead font-semibold text-ink-2 active:opacity-70">
              <span>{format(t('studio.home.rest'), {n: rest.length})}</span>
              <span className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}><ChevronIcon size={18}/></span>
            </button>
          )}
          {open && <ul className="m-0 list-none p-0">{rest.map(item)}</ul>}
        </>
      )}
    </>
  )
}

/** Found rows stay in the order of the search: names first, then the nearest town. */
const splitFound = <R extends ResortRow>(rows: R[]) => ({waiting: rows.filter(r => waitingIn(r) > 0), rest: rows.filter(r => waitingIn(r) === 0)})

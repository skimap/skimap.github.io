import {useLang} from '../i18n'
import {fold} from '../map/euAreas'
import type {ResortCount} from './api'
import {byTown, type ResortTowns} from './resortTowns'

export interface ResortRow { resort: string | null; new: number; reports: number; unsorted: number; segments: number }

const files = (r: ResortRow) => r.new + r.reports + r.unsorted
const total = (r: ResortRow) => files(r) + r.segments

/** Server counts and slope-section counts joined by resort: most files waiting first, then most sections, then by name, Unknown last. */
export function resortRows(server: ResortCount[], seg: Map<string | null, number>): ResortRow[] {
  const rows = new Map<string | null, ResortRow>()
  for (const c of server) rows.set(c.resort, {...c, segments: seg.get(c.resort) ?? 0})
  for (const [resort, n] of seg) if (!rows.has(resort)) rows.set(resort, {resort, new: 0, reports: 0, unsorted: 0, segments: n})
  return [...rows.values()].sort((a, b) => {
    if ((a.resort === null) !== (b.resort === null)) return a.resort === null ? 1 : -1
    // Files wait for a person; slope sections outnumber them everywhere and would bury a resort with new days.
    return files(b) - files(a) || total(b) - total(a) || String(a.resort).localeCompare(String(b.resort), 'hu')
  })
}

/** The rows a query finds: by name in the order they come, then by a town near them, nearest first, with that town. */
export function findRows(rows: ResortRow[], towns: ResortTowns, query: string): (ResortRow & {town?: string})[] {
  const q = fold(query.trim())
  if (q === '') return rows
  const byName = new Map(rows.map(r => [r.resort, r]))
  const near = byTown(rows.flatMap(r => r.resort === null ? [] : [r.resort]), towns, query)
  return [...rows.filter(r => r.resort !== null && fold(r.resort).includes(q)), ...near.map(n => ({...byName.get(n.resort)!, town: n.town}))]
}

const NO_TOWNS: ResortTowns = new Map()

interface Props { rows: ResortRow[]; /** the towns that find a resort too */ towns?: ResortTowns; query: string; onQuery: (q: string) => void; onOpen: (resort: string | null) => void }

export function ResortListView({rows, towns = NO_TOWNS, query, onQuery, onOpen}: Props) {
  const {t} = useLang()
  const shown = findRows(rows, towns, query)
  return (
    <div className="mx-auto w-full max-w-3xl p-4">
      <input type="search" value={query} onChange={e => onQuery(e.target.value)} placeholder={t('studio.search')}
        aria-label={t('studio.search')}
        className="w-full min-h-[44px] rounded-btn border border-field-border bg-surface px-3 text-body text-ink"/>
      {shown.length === 0
        ? <p className="mt-4 text-subhead text-ink-2">{t('studio.nothing')}</p>
        : (
          <div className="overflow-x-auto">
          <table className="mt-4 w-full text-left text-body">
            <thead>
              <tr className="text-footnote text-ink-2">
                <th className="py-2 pr-2 font-normal"/>
                <th className="px-2 font-normal">{t('studio.col.new')}</th>
                <th className="px-2 font-normal">{t('studio.col.reports')}</th>
                <th className="px-2 font-normal">{t('studio.col.unsorted')}</th>
                <th className="px-2 font-normal">{t('studio.col.segments')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.resort ?? '\0unknown'} className="border-t border-separator">
                  <td className="py-1 pr-2">
                    <button type="button" onClick={() => onOpen(r.resort)}
                      className="min-h-[44px] w-full text-left font-semibold text-accent-text">
                      {r.resort ?? t('studio.unknownResort')}
                      {r.town && <span className="block text-footnote font-normal text-ink-2">{r.town}</span>}
                    </button>
                  </td>
                  <td className="px-2 tabular-nums">{r.new}</td>
                  <td className="px-2 tabular-nums">{r.reports}</td>
                  <td className="px-2 tabular-nums">{r.unsorted}</td>
                  <td className="px-2 tabular-nums">{r.segments}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
    </div>
  )
}
